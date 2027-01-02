import { beforeEach, describe, expect, it, vi } from "vitest"
import type { CallApi } from "./callApi"
import type { CallGrant } from "./types"

const mocks = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), calls: [] as unknown[] }))
vi.mock("sonner", () => ({ toast: { error: mocks.error, info: mocks.info } }))

/** Rejects when told to, so a test can act in the middle of a request. */
const deferred = <T,>() => {
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((_, no) => { reject = no })
    return { promise, reject }
}

type GetGrant = (request: { clientId: string }) => Promise<unknown>
type Snapshot = Record<string, unknown> & { mic: { muted: boolean; pending: boolean; deviceId?: string; error?: unknown } }

const OFF = { muted: true, pending: false }
const IDLE: Snapshot = { status: "idle", mic: OFF, devices: { mics: [] }, speaker: { blocked: false }, participants: [] }

vi.mock("@frappe/finch", () => {
    class CallError extends Error {
        constructor(readonly code: string, message: string) { super(message) }
    }
    class Call {
        snapshot = IDLE
        getGrant: GetGrant = async () => null
        listener = () => {}
        onEnded = (_event: { reason: string }) => {}
        constructor() { mocks.calls.push(this) }
        subscribe = (listener: () => void) => { this.listener = listener }
        on = (_event: "ended", listener: (event: { reason: string }) => void) => { this.onEnded = listener }
        update = (patch: Partial<Snapshot>) => { this.snapshot = { ...this.snapshot, ...patch }; this.listener() }
        end = (reason: string) => { this.update({ ...IDLE, status: "ended" }); this.onEnded({ reason }) }
        join = vi.fn(async ({ getGrant }: { getGrant: GetGrant }) => {
            this.getGrant = getGrant
            this.update({ status: "joining" })
            await getGrant({ clientId: "tab" })
            this.update({ status: "joined", mic: { muted: false, pending: false, deviceId: "built-in" } })
        })
        leave = vi.fn(async () => { if (this.snapshot.status !== "ended") this.end("left") })
        mic = { setDevice: vi.fn(async () => {}) }
    }
    return { Call, CallError }
})

const { CallSession } = await import("./callSession")

type FakeCall = {
    getGrant: GetGrant
    update: (patch: Partial<Snapshot>) => void
    end: (reason: string) => void
    join: ReturnType<typeof vi.fn>
    leave: ReturnType<typeof vi.fn>
    mic: { setDevice: ReturnType<typeof vi.fn> }
}

const calls = () => mocks.calls as FakeCall[]
const grantFor = (channelID: string) =>
    ({ call: `call-${channelID}`, channel_id: channelID, grant: { token: channelID } }) as unknown as CallGrant

const createApi = () => ({
    join: vi.fn<CallApi["join"]>(async (channelID) => grantFor(channelID)),
    renew: vi.fn<CallApi["renew"]>(async () => grantFor("general")),
})

const joined = async () => {
    const [session, api] = [new CallSession(), createApi()]
    await session.join("general", api)
    return { session, api, call: calls()[0] }
}

describe("CallSession", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.calls.length = 0
        vi.stubGlobal("window", {})
    })

    it("joins with the microphone on", async () => {
        const { session, api, call } = await joined()
        expect(call.join).toHaveBeenCalledWith(expect.objectContaining({ mic: true }))
        expect(api.join).toHaveBeenCalledWith("general", "tab")
        expect(session.getState()).toMatchObject({ phase: "joined", channelID: "general", muted: false, microphoneID: "built-in" })
    })

    it("ignores a second click while joining and after joining", async () => {
        const [session, api] = [new CallSession(), createApi()]
        await Promise.all([session.join("general", api), session.join("general", api)])
        await session.join("general", api)
        expect(api.join).toHaveBeenCalledTimes(1)
    })

    it("does not connect when the user leaves before Finch has loaded", async () => {
        const [session, api] = [new CallSession(), createApi()]
        const joining = session.join("general", api)
        session.leave()
        await joining
        expect(api.join).not.toHaveBeenCalled()
        expect(session.getState().phase).toBe("idle")
    })

    it("says nothing when the user leaves while connecting", async () => {
        const [session, api, grant] = [new CallSession(), createApi(), deferred<CallGrant>()]
        api.join.mockReturnValue(grant.promise)
        const joining = session.join("general", api)
        await vi.waitFor(() => expect(api.join).toHaveBeenCalled())
        session.leave()
        grant.reject(new Error("cancelled"))
        await joining
        expect(calls()[0].leave).toHaveBeenCalled()
        expect(session.getState().phase).toBe("idle")
        expect(mocks.error).not.toHaveBeenCalled()
        expect(mocks.info).not.toHaveBeenCalled()
    })

    it("stays in the call and says once that the microphone is blocked", async () => {
        const { session, call } = await joined()
        const error = { code: "permission_denied", cause: Object.assign(new Error("denied"), { name: "NotAllowedError" }) }
        call.update({ mic: { ...OFF, error } })
        call.update({ participants: [] })
        expect(session.getState()).toMatchObject({ phase: "joined", muted: true })
        expect(mocks.error).toHaveBeenCalledTimes(1)
        expect(mocks.error).toHaveBeenCalledWith("Microphone access is blocked. You are in the call, but muted.")
    })

    it("tells when switching the microphone fails, but not when the user left", async () => {
        const { session, call } = await joined()
        call.mic.setDevice.mockRejectedValueOnce({ code: "cancelled" })
        await session.selectMicrophone("headset")
        expect(mocks.error).not.toHaveBeenCalled()
        call.mic.setDevice.mockRejectedValueOnce({ cause: Object.assign(new Error("busy"), { name: "NotReadableError" }) })
        await session.selectMicrophone("headset")
        expect(mocks.error).toHaveBeenCalledWith("Your microphone is in use by another app.")
    })

    it("leaves the first call when joining another", async () => {
        const { session, api, call } = await joined()
        await session.join("random", api)
        expect(call.leave).toHaveBeenCalled()
        expect(session.getState()).toMatchObject({ phase: "joined", channelID: "random" })
        expect(mocks.info).not.toHaveBeenCalled()
    })

    it.each([
        ["session_ended", "The call has ended."],
        ["removed", "You were removed from the call."],
        ["connection_lost", "You lost the connection to the call."],
    ])("resets with a message after %s", async (reason, message) => {
        const { session, call } = await joined()
        call.end(reason)
        expect(session.getState().phase).toBe("idle")
        expect(mocks.info).toHaveBeenCalledWith(message)
    })

    it("stays in the call while Finch reconnects", async () => {
        const { session, call } = await joined()
        call.update({ status: "reconnecting" })
        expect(session.getState()).toMatchObject({ phase: "joined", reconnecting: true, channelID: "general" })
        call.update({ status: "joined" })
        expect(session.getState().reconnecting).toBe(false)
    })

    it("resets when the server refuses to join, showing its reason", async () => {
        const [session, api] = [new CallSession(), createApi()]
        api.join.mockRejectedValue({ httpStatus: 403, _server_messages: JSON.stringify([JSON.stringify({ message: "Not a member" })]) })
        await session.join("general", api)
        expect(session.getState().phase).toBe("idle")
        expect(mocks.error).toHaveBeenCalledWith("Not a member")
    })

    it("renews the same call, and stops retrying only when refused", async () => {
        const { api, call } = await joined()
        expect(await call.getGrant({ clientId: "tab" })).toEqual({ token: "general" })
        expect(api.renew).toHaveBeenCalledWith("call-general", "tab")

        const offline = { httpStatus: 417 }
        api.renew.mockRejectedValueOnce(offline)
        await expect(call.getGrant({ clientId: "tab" })).rejects.toBe(offline)
        api.renew.mockRejectedValueOnce({ httpStatus: 403 })
        await expect(call.getGrant({ clientId: "tab" })).rejects.toMatchObject({ code: "access_denied" })
    })
})
