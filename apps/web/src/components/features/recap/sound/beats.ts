export const BEAT_SECONDS = 60 / 84
export const LOOP_SECONDS = 16 * BEAT_SECONDS
/** Each file opens with the loop's last tenth of a second and closes with its first, so a decoder's padding stays outside the loop. */
export const LEAD_SECONDS = 0.1

/** The first beat at or after `time`, counted from `origin`. */
export function nextBeat(time: number, origin: number): number {
    return origin + Math.ceil((time - origin) / BEAT_SECONDS) * BEAT_SECONDS
}

/** How far into the loop the music is at `time`, when the loop begins from its top at `origin`. */
export function loopPlace(time: number, origin: number): number {
    const place = (time - origin) % LOOP_SECONDS
    return place < 0 ? place + LOOP_SECONDS : place
}
