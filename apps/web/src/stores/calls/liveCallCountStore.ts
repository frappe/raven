type Listener = () => void

/** How many people are in each channel's call. Subscriptions are per channel, so a change updates one row. */
export class LiveCallCountStore {
    private counts = new Map<string, number>()
    private listeners = new Map<string, Set<Listener>>()
    /** Channels an event changed since the latest fetch began. */
    private changed = new Set<string>()

    getCount(channelID: string): number {
        return this.counts.get(channelID) ?? 0
    }

    subscribe(channelID: string, listener: Listener): () => void {
        const set = this.listeners.get(channelID) ?? new Set()
        this.listeners.set(channelID, set.add(listener))
        return () => {
            set.delete(listener)
            if (set.size === 0 && this.listeners.get(channelID) === set) this.listeners.delete(channelID)
        }
    }

    /** Applies an event. */
    setCount(channelID: string, people: number) {
        this.changed.add(channelID)
        this.write(channelID, people)
    }

    /** Returns a setter for a fetch's response. Newer events win over it, and so does a later fetch. */
    beginFetch(): (counts: Record<string, number>) => void {
        const changed = new Set<string>()
        this.changed = changed
        return (counts) => {
            if (this.changed !== changed) return
            for (const channelID of new Set([...this.counts.keys(), ...Object.keys(counts)])) {
                if (!changed.has(channelID)) this.write(channelID, counts[channelID] ?? 0)
            }
        }
    }

    private write(channelID: string, people: number) {
        if (this.getCount(channelID) === people) return
        if (people > 0) this.counts.set(channelID, people)
        else this.counts.delete(channelID)
        this.listeners.get(channelID)?.forEach((listener) => listener())
    }
}

export const liveCallCountStore = new LiveCallCountStore()
