import type { LiveCall } from "./types"

type Listener = () => void

/**
 * The live call of each channel, if any. Every server event carries the full
 * state, so this is a replace-only store, like the typing store.
 */
export class LiveCallStore {
    private calls = new Map<string, LiveCall>()
    private revisions = new Map<string, number>()
    private listeners = new Map<string, Set<Listener>>()

    getCall(channelID: string): LiveCall | null {
        return this.calls.get(channelID) ?? null
    }

    subscribe(channelID: string, listener: Listener): () => void {
        const set = this.listeners.get(channelID) ?? new Set()
        this.listeners.set(channelID, set.add(listener))
        return () => {
            set.delete(listener)
            if (set.size === 0 && this.listeners.get(channelID) === set) this.listeners.delete(channelID)
        }
    }

    setCall(channelID: string, call: LiveCall | null) {
        this.nextRevision(channelID)
        if (!call && !this.calls.has(channelID)) return
        if (call) this.calls.set(channelID, call)
        else this.calls.delete(channelID)
        this.listeners.get(channelID)?.forEach((listener) => listener())
    }

    /** Returns a setter for a fetch's response. It does nothing if an event or a later fetch came first. */
    beginFetch(channelID: string): (call: LiveCall | null) => void {
        const revision = this.nextRevision(channelID)
        return (call) => {
            if (this.revisions.get(channelID) === revision) this.setCall(channelID, call)
        }
    }

    private nextRevision(channelID: string): number {
        const revision = (this.revisions.get(channelID) ?? 0) + 1
        this.revisions.set(channelID, revision)
        return revision
    }
}

export const liveCallStore = new LiveCallStore()
