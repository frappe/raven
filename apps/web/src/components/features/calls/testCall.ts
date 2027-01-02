import type { UserData } from "@db"
import type { CallPerson } from "@stores/calls/callPeople"
import { IDLE_CALL, type CallState } from "@stores/calls/callState"
import type { CurrentCall } from "./hooks/useCurrentCall"

/** Builders for the rendering tests. */
export const testPerson = (name: string, patch: Partial<CallPerson> = {}): CallPerson => ({
    id: name,
    user: { name, full_name: name } as UserData,
    isYou: false,
    speaking: false,
    microphone: "on",
    ...patch,
})

export const testCall = (people: CallPerson[], state: Partial<CallState> = {}): CurrentCall => ({
    state: { ...IDLE_CALL, phase: "joined", channelID: "design", muted: false, ...state },
    channel: { id: "design", name: "design", href: "/team/design", type: "Public" },
    people,
    startedAt: Date.now() - 65_000,
})
