import { useEffect, useState } from "react"

/** Seconds since a moment (in milliseconds). Ticks on the whole second, so two clocks on screen agree. */
export const useElapsedSeconds = (since: number): number => {
    const [now, setNow] = useState(() => Date.now())
    const elapsed = Math.max(0, now - since)

    useEffect(() => {
        // A little late rather than early: an early timer would find the same second, and could stop the clock.
        const timer = window.setTimeout(() => setNow(Date.now()), 1020 - (elapsed % 1000))
        return () => window.clearTimeout(timer)
    }, [now, elapsed])

    return Math.floor(elapsed / 1000)
}
