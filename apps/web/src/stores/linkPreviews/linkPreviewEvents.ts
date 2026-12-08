/**
 * In-app fan-out of the `link_previews_updated` realtime event.
 *
 * Same reason as messageEvents: useFrappeEventListener's cleanup calls
 * socket.off(event) WITHOUT the handler, removing every listener for that
 * event. So only ONE hook may subscribe to a given socket event. That one
 * place is useLinkPreviewsRealtime (app-level, always mounted). The link lists
 * that refetch when a preview arrives subscribe HERE, and unmounting only
 * removes their own callback.
 */

type Listener = (channelID: string) => void

const listeners = new Set<Listener>()

/** Called by useLinkPreviewsRealtime only, the single socket subscriber. */
export const broadcastLinkPreviewsUpdated = (channelID: string) => {
	listeners.forEach((listener) => listener(channelID))
}

/** Subscribe to rebroadcast link preview events. Returns the unsubscribe. */
export const subscribeToLinkPreviewsUpdated = (listener: Listener) => {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
