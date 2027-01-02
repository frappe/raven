import { useContext, useSyncExternalStore } from "react"
import { FrappeConfig, FrappeContext } from "frappe-react-sdk"
import { createCallApi } from "./callApi"
import { callSession } from "./callSession"
import type { CallState } from "./callState"

/** One value of the current call. It must keep its identity while nothing changed. */
const useCallValue = <T,>(select: (state: CallState) => T): T =>
    useSyncExternalStore(callSession.subscribe, () => select(callSession.getState()))

/** Everything about the current call. Changes often: use it only where the people are shown. */
export const useCallState = (): CallState => useCallValue((state) => state)

/** The channel whose call this tab is in, or "". */
export const useCallChannelID = (): string => useCallValue((state) => state.channelID)

/** Whether this tab is in a call, or joining one. */
export const useIsInCall = (): boolean => useCallValue((state) => state.phase !== "idle")

export const useJoinCall = (channelID: string) => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    return () => { void callSession.join(channelID, createCallApi(call)) }
}
