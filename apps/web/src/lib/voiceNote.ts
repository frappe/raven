export const WAVEFORM_BARS = 48
// The server's cap (_MAX_WAVEFORM_BARS); recordings send WAVEFORM_BARS.
const MAX_WAVEFORM_BARS = 64

/** A voice note's payload, stored in the message's `json`. */
export type VoiceNoteMeta = { duration: number; waveform: number[] }

/** Loudness (RMS) of each of `bars` equal stretches of the samples. */
const stretchLoudness = (samples: ArrayLike<number>, bars: number): number[] =>
    Array.from({ length: bars }, (_, bar) => {
        // start < length for every bar, so end never runs past the samples
        const start = Math.floor((bar * samples.length) / bars)
        const end = Math.max(start + 1, Math.floor(((bar + 1) * samples.length) / bars))
        let energy = 0
        for (let index = start; index < end; index++) energy += samples[index] * samples[index]
        return Math.sqrt(energy / (end - start))
    })

/** Each bar takes a quarter from each neighbour, so the outline rises and falls instead of jumping. */
const blendNeighbours = (levels: number[]): number[] =>
    levels.map((level, index) => ((levels[index - 1] ?? level) + 2 * level + (levels[index + 1] ?? level)) / 4)

/**
 * A clip's waveform: loudness per bar, scaled so the loudest bar is 100.
 * Loudness and not the peak: nearly every stretch of speech has one loud sample, so peaks draw a flat block.
 */
export const waveformBars = (samples: ArrayLike<number>, bars = WAVEFORM_BARS): number[] => {
    if (samples.length === 0) return new Array<number>(bars).fill(0)
    const levels = blendNeighbours(stretchLoudness(samples, bars))
    const loudest = Math.max(...levels)
    return levels.map((level) => (loudest === 0 ? 0 : Math.round((level / loudest) * 100)))
}

/** A voice note's `json` (object, or string from a fetch); null unless it has a usable duration. */
export const parseVoiceJson = (json: unknown): VoiceNoteMeta | null => {
    let value = json
    if (typeof value === "string") {
        try {
            value = JSON.parse(value)
        } catch {
            return null
        }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null
    const { duration, waveform } = value as { duration?: unknown; waveform?: unknown }
    if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return null
    const bars = Array.isArray(waveform)
        ? waveform
            .filter((bar): bar is number => typeof bar === "number" && Number.isFinite(bar))
            .slice(0, MAX_WAVEFORM_BARS)
            .map((bar) => Math.min(100, Math.max(0, Math.round(bar))))
        : []
    return { duration, waveform: bars }
}
