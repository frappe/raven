/**
 * `heights` are 0–100, fixed once drawn; `tickedAt` (performance.now) times the scroll between ticks;
 * `count` numbers the ticks, so each bar keeps one identity as it scrolls.
 */
type RecordingMeterState = { elapsed: number; heights: number[]; tickedAt: number; count: number }

export type RecordingMeter = {
    get: () => RecordingMeterState
    subscribe: (listener: () => void) => () => void
    tick: (elapsed: number, level: number, at?: number) => void
}

/** How often the recorder samples the mic: one bar per tick. */
export const TICK_MS = 100

// Quiet speech is about this loud: scaling against at least this keeps room noise low before anyone speaks.
const LOUDEST_FLOOR = 0.05
// Per tick the scale relaxes (half-life ~3.4s), so one spike doesn't shrink the rest of the take.
const LOUDEST_DECAY = 0.98

/**
 * The live timer and levels of one recording, outside React state: only the meter
 * that reads them re-renders on each tick, not the composer around it.
 */
export const createRecordingMeter = (maxLevels: number): RecordingMeter => {
    let state: RecordingMeterState = { elapsed: 0, heights: [], tickedAt: 0, count: 0 }
    // The recent loudest level: each bar is scaled once against it, so bars keep their shape as they scroll.
    let loudest = LOUDEST_FLOOR
    // Each bar is half this tick and half the one before, so the line rises and falls instead of jumping.
    let previousLevel: number | null = null
    const listeners = new Set<() => void>()
    return {
        get: () => state,
        subscribe: (listener) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        tick: (elapsed, level, at = performance.now()) => {
            const blended = ((previousLevel ?? level) + level) / 2
            previousLevel = level
            loudest = Math.max(LOUDEST_FLOOR, blended, loudest * LOUDEST_DECAY)
            const height = Math.round((blended / loudest) * 100)
            state = { elapsed, heights: [...state.heights.slice(-(maxLevels - 1)), height], tickedAt: at, count: state.count + 1 }
            listeners.forEach((listener) => listener())
        },
    }
}
