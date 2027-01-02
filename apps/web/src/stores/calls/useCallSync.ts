import { useFrappeEventListener } from "frappe-react-sdk"
import { liveCallStore } from "./liveCallStore"
import type { LiveCall } from "./types"

type CallUpdatedEvent = { channel_id: string; call: LiveCall | null }

/** Mounted once at the app shell: the only subscriber to raven_call_updated, as its cleanup removes every listener of the event. */
export const useCallSync = () => {
    useFrappeEventListener("raven_call_updated", (event: CallUpdatedEvent) => {
        if (event?.channel_id) liveCallStore.setCall(event.channel_id, event.call ?? null)
    })
}
