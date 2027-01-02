import { useCallback, useContext, useEffect, useSyncExternalStore } from "react"
import { FrappeConfig, FrappeContext, useFrappeEventListener } from "frappe-react-sdk"
import { subscribeConnectionEpoch } from "@stores/connectionFreshness"
import { fetchLiveCallCounts } from "./callApi"
import { liveCallCountStore } from "./liveCallCountStore"

type CountUpdatedEvent = { channel_id: string; people: number }

/** How many people are in the channel's call, for its sidebar row. */
export const useLiveCallCount = (channelID: string): number =>
    useSyncExternalStore(
        useCallback((onChange) => liveCallCountStore.subscribe(channelID, onChange), [channelID]),
        () => liveCallCountStore.getCount(channelID),
    )

/**
 * Mounted once at the app shell: fetches the counts, again after every connection
 * break, and is the only subscriber to raven_call_count_updated.
 */
export const useLiveCallCountSync = () => {
    const { call } = useContext(FrappeContext) as FrappeConfig

    useEffect(() => {
        if (!window.frappe?.boot?.raven_calls_enabled) return
        const load = () => {
            const apply = liveCallCountStore.beginFetch()
            fetchLiveCallCounts(call).then(apply, () => { /* keep what we have */ })
        }
        load()
        return subscribeConnectionEpoch(load)
    }, [call])

    useFrappeEventListener("raven_call_count_updated", (event: CountUpdatedEvent) => {
        if (event?.channel_id) liveCallCountStore.setCount(event.channel_id, event.people)
    })
}
