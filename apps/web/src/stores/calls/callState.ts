import type { CallSnapshot, Device, Participant } from "@frappe/finch"

export type CallPhase = "idle" | "joining" | "joined"

/** What the interface needs to know about the call this tab is in. */
export type CallState = {
    readonly phase: CallPhase
    readonly channelID: string
    /** When this tab started to join, in milliseconds. */
    readonly joinedAt: number
    readonly reconnecting: boolean
    readonly muted: boolean
    /** Waiting for the browser's permission prompt or the device. */
    readonly microphoneBusy: boolean
    readonly microphoneID: string
    readonly microphones: readonly Device[]
    readonly soundBlocked: boolean
    readonly participants: readonly Participant[]
}

export const IDLE_CALL: CallState = Object.freeze({
    phase: "idle",
    channelID: "",
    joinedAt: 0,
    reconnecting: false,
    muted: true,
    microphoneBusy: false,
    microphoneID: "",
    microphones: [],
    soundBlocked: false,
    participants: [],
})

/** The part of a Finch snapshot we show. */
export const fromSnapshot = ({ status, mic, devices, speaker, participants }: CallSnapshot): Partial<CallState> => ({
    phase: status === "joined" || status === "reconnecting" ? "joined" : "joining",
    reconnecting: status === "reconnecting",
    muted: mic.muted,
    microphoneBusy: mic.pending,
    microphoneID: mic.deviceId ?? "",
    microphones: devices.mics,
    soundBlocked: speaker.blocked,
    participants,
})

/** Applies a patch, or returns the same object when nothing changed. */
export const patchState = (state: CallState, patch: Partial<CallState>): CallState => {
    const keys = Object.keys(patch) as (keyof CallState)[]
    return keys.every((key) => Object.is(state[key], patch[key])) ? state : { ...state, ...patch }
}
