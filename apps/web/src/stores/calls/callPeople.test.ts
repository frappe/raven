import type { Participant } from "@frappe/finch"
import { describe, expect, it } from "vitest"
import type { UserData } from "@db"
import { CallPeople, visibleFaces, type CallPerson } from "./callPeople"
import { IDLE_CALL, type CallState } from "./callState"
import type { LiveCall } from "./types"

const USERS = new Map(["me", "ana", "ben"].map((name) => [name, { name, full_name: name.toUpperCase() } as UserData]))
const TRACK = {} as MediaStreamTrack
const participant = (id: string, patch: Partial<Participant> = {}): Participant => ({
    id,
    userId: `subject-${id}`,
    name: `subject-${id}`,
    role: "member",
    isLocal: false,
    isSpeaking: false,
    handRaised: false,
    mic: { muted: false, track: TRACK },
    camera: { enabled: false },
    screen: { enabled: false },
    ...patch,
})
const you = participant("m", { isLocal: true })

const listPeople = (state: Partial<CallState>, connections: Record<string, string> = {}) => {
    const participants = Object.entries(connections).map(([connection, user]) => ({ connection, user }))
    const liveCall = { call: "c", channel_id: "general", started_at: "", participants } as LiveCall
    return new CallPeople({ ...IDLE_CALL, phase: "joined", muted: false, ...state }, liveCall, USERS, "me").list()
}

describe("CallPeople", () => {
    it("lists you first and each person once", () => {
        const people = listPeople(
            { participants: [participant("a1"), participant("a2"), you] },
            { a1: "ana", a2: "ana" },
        )
        expect(people.map(({ id }) => id)).toEqual(["me", "ana"])
        expect(people[0].isYou).toBe(true)
    })

    it("uses Finch's name for someone the server hasn't reported yet", () => {
        const [person] = listPeople({ participants: [participant("x", { name: "Zoe" })] })
        expect(person).toMatchObject({ id: "x", user: { full_name: "Zoe" } })
    })

    it("marks a person as speaking from any of their connections", () => {
        const people = listPeople(
            { participants: [participant("a1"), participant("a2", { isSpeaking: true })] },
            { a1: "ana", a2: "ana" },
        )
        expect(people[0].speaking).toBe(true)
    })

    const microphoneOf = (...mics: Participant["mic"][]) => {
        const participants = mics.map((mic, index) => participant(`a${index}`, { mic }))
        return listPeople({ participants }, { a0: "ana", a1: "ana" })[0].microphone
    }

    it("mutes a person only when no connection has an open microphone", () => {
        expect(microphoneOf({ muted: true, track: TRACK }, { muted: false, track: TRACK })).toBe("on")
        expect(microphoneOf({ muted: true, track: TRACK }, { muted: true })).toBe("muted")
    })

    it("knows a microphone that has not started", () => {
        expect(microphoneOf({ muted: true })).toBe("none")
    })

    it("takes your own microphone from the session, but not while it starts", () => {
        const participants = [you]
        expect(listPeople({ participants, muted: true })[0].microphone).toBe("muted")
        expect(listPeople({ participants, muted: false })[0].microphone).toBe("on")
        expect(listPeople({ participants, muted: true, microphoneBusy: true })[0].microphone).toBe("on")
    })
})

describe("visibleFaces", () => {
    const person = (id: string, speaking = false) => ({ id, speaking }) as CallPerson
    const ids = (people: CallPerson[]) => visibleFaces(people, 3).map(({ id }) => id)

    it("shows the first few", () => {
        expect(ids([person("a"), person("b", true), person("c"), person("d", true)])).toEqual(["a", "b", "c"])
    })

    it("makes room for a speaker who would be hidden", () => {
        expect(ids([person("a"), person("b"), person("c"), person("d", true)])).toEqual(["a", "b", "d"])
    })
})
