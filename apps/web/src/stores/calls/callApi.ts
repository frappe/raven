import type { FrappeConfig } from "frappe-react-sdk"
import type { CallGrant, LiveCall } from "./types"

type Caller = FrappeConfig["call"]
type Response<T> = { message?: T }

export const fetchLiveCall = (caller: Caller, channelID: string): Promise<LiveCall | null> =>
    caller
        .get<Response<LiveCall>>("raven.api.calls.get_live_call", { channel_id: channelID })
        .then((response) => response.message ?? null)

/** How many people are in the call of each of the user's channels. Channels without a call are left out. */
export const fetchLiveCallCounts = (caller: Caller): Promise<Record<string, number>> =>
    caller
        .get<Response<Record<string, number>>>("raven.api.calls.get_live_call_counts")
        .then((response) => response.message ?? {})

/** The endpoint identifies this tab, so one user can be in a call from two tabs. */
export type CallApi = {
    join: (channelID: string, endpoint: string) => Promise<CallGrant>
    renew: (call: string, endpoint: string) => Promise<CallGrant>
}

export const createCallApi = (caller: Caller): CallApi => {
    const post = (method: string, params: Record<string, string>) =>
        caller
            .post<{ message: CallGrant }>(`raven.api.calls.${method}`, params)
            .then((response) => response.message)
    return {
        join: (channelID, endpoint) => post("join", { channel_id: channelID, endpoint }),
        renew: (call, endpoint) => post("renew", { call, endpoint }),
    }
}
