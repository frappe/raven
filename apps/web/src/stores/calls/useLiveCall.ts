import { useCallback, useContext, useEffect, useSyncExternalStore } from "react"
import { FrappeConfig, FrappeContext } from "frappe-react-sdk"
import { subscribeConnectionEpoch } from "@stores/connectionFreshness"
import { fetchLiveCall } from "./callApi"
import { liveCallStore } from "./liveCallStore"
import type { LiveCall } from "./types"

/**
 * The channel's live call, or null. Fetched on mount and after every connection
 * break. In between, useCallSync applies the live events.
 */
export const useLiveCall = (channelID: string): LiveCall | null => {
    const { call } = useContext(FrappeContext) as FrappeConfig

    useEffect(() => {
        if (!channelID) return
        const load = () => {
            const apply = liveCallStore.beginFetch(channelID)
            fetchLiveCall(call, channelID).then(apply, () => { /* keep what we have */ })
        }
        load()
        return subscribeConnectionEpoch(load)
    }, [call, channelID])

    const subscribe = useCallback(
        (onChange: () => void) => liveCallStore.subscribe(channelID, onChange),
        [channelID],
    )
    return useSyncExternalStore(subscribe, () => liveCallStore.getCall(channelID))
}
