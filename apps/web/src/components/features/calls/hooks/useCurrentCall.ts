import { useUsersById } from "@hooks/useMessageRowLookups"
import { getDateObject } from "@lib/date"
import { sessionUser } from "@lib/sessionUser"
import { CallPeople, type CallPerson } from "@stores/calls/callPeople"
import type { CallState } from "@stores/calls/callState"
import { useCallState } from "@stores/calls/useCallSession"
import { useLiveCall } from "@stores/calls/useLiveCall"
import { useCallChannel, type CallChannel } from "./useCallChannel"

export type CurrentCall = {
    state: CallState
    channel: CallChannel
    people: CallPerson[]
    /** In milliseconds. */
    startedAt: number
}

/** What the chip and the panel show about the call this tab is in. */
export const useCurrentCall = (): CurrentCall => {
    const state = useCallState()
    const liveCall = useLiveCall(state.channelID)
    const channel = useCallChannel(state.channelID)
    const usersByID = useUsersById()
    return {
        state,
        channel,
        people: new CallPeople(state, liveCall, usersByID, sessionUser().name).list(),
        startedAt: getDateObject(liveCall?.started_at ?? "").valueOf() || state.joinedAt,
    }
}
