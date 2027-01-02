import type { Call, CallError, EndReason } from "@frappe/finch"
import { toast } from "sonner"
import { randomUUID } from "@lib/uuid"
import type { CallApi } from "./callApi"
import { endedMessage, isCancelled, joinFailedMessage, microphoneMessage } from "./callErrors"
import { createGetGrant } from "./callGrants"
import { fromSnapshot, IDLE_CALL, patchState, type CallState } from "./callState"

/**
 * The one call this tab can be in. It lives outside React and the router, so
 * moving between channels never drops the call. Finch loads on the first join,
 * plays the others' audio, and renews and reconnects by itself.
 */
export class CallSession {
    private state = IDLE_CALL
    private listeners = new Set<() => void>()
    /** Kept between calls, so the chosen microphone is too. */
    private call: Call | null = null
    /** Goes up whenever the call changes, so late answers for an earlier call are dropped. */
    private attempt = 0
    private microphoneError: CallError | undefined

    getState = (): CallState => this.state

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
    }

    /** Joins the channel's call, leaving any other. Does nothing if already in it or joining it. */
    async join(channelID: string, api: CallApi) {
        if (this.state.channelID === channelID) return
        this.leave()
        const attempt = this.attempt
        this.setState({ ...IDLE_CALL, phase: "joining", channelID, joinedAt: Date.now() })
        try {
            await this.connect(channelID, api, attempt)
        } catch (error) {
            if (attempt === this.attempt) this.fail(joinFailedMessage(error))
        }
    }

    leave = () => {
        this.attempt += 1
        this.setState(IDLE_CALL)
        void this.call?.leave()
    }

    toggleMute = () => { void this.call?.mic.toggleMute() }

    /** Picking a microphone never unmutes. */
    selectMicrophone = async (deviceID: string) => {
        try {
            await this.call?.mic.setDevice(deviceID)
        } catch (error) {
            if (!isCancelled(error)) toast.error(microphoneMessage(error))
        }
    }

    refreshMicrophones = () => { void this.call?.devices.refresh() }

    /** Call from a click: browsers then allow the audio they blocked. */
    enableSound = () => { void this.call?.speaker.resume() }

    private async connect(channelID: string, api: CallApi, attempt: number) {
        const finch = await import("@frappe/finch")
        if (attempt !== this.attempt) return
        this.call ??= this.createCall(finch.Call)
        await this.call.join({ getGrant: createGetGrant(channelID, api, finch.CallError), mic: true })
    }

    private createCall(FinchCall: typeof Call): Call {
        const call = new FinchCall({ clientId: randomUUID() })
        call.subscribe(() => this.onSnapshot(call))
        call.on("ended", ({ reason }) => this.onEnded(reason))
        return call
    }

    private onSnapshot({ snapshot }: Call) {
        // Between calls, Finch still reports the end of the last one.
        if (this.state.phase === "idle" || snapshot.status === "idle" || snapshot.status === "ended") return
        this.setState(patchState(this.state, fromSnapshot(snapshot)))
        if (snapshot.status === "joined") this.reportMicrophone(snapshot.mic.error)
    }

    private onEnded(reason: EndReason) {
        if (reason === "left") return
        this.leave()
        toast.info(endedMessage(reason))
    }

    /** A microphone that doesn't open leaves the user in the call, muted. */
    private reportMicrophone(error: CallError | undefined) {
        if (error && error !== this.microphoneError) toast.error(microphoneMessage(error))
        this.microphoneError = error
    }

    private fail(message: string) {
        this.leave()
        toast.error(message)
    }

    private setState(state: CallState) {
        if (state === this.state) return
        this.state = state
        this.listeners.forEach((listener) => listener())
    }
}

export const callSession = new CallSession()
