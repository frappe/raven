import { useLayoutEffect, useSyncExternalStore } from "react"

/**
 * Counts the places on screen that show the current call (a header's chip, the
 * panel). While there are none, the app shell shows its own chip, so the call is
 * reachable on every page without each page knowing about calls.
 */
export class CallSpots {
    private count = 0
    private listeners = new Set<() => void>()

    hasAny = (): boolean => this.count > 0

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
    }

    /** Takes a place. Returns the function that gives it up. */
    hold = (): (() => void) => {
        this.change(1)
        return () => this.change(-1)
    }

    private change(by: number) {
        this.count += by
        this.listeners.forEach((listener) => listener())
    }
}

const callSpots = new CallSpots()

/** Marks the calling component as showing the call while it is mounted. Runs before paint, so chips never overlap. */
export const useCallSpot = () => useLayoutEffect(() => callSpots.hold(), [])

export const useHasCallSpot = (): boolean => useSyncExternalStore(callSpots.subscribe, callSpots.hasAny)
