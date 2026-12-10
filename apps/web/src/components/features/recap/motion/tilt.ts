import type { Spring } from "./spring"

export const TURN: Spring = { pull: 34, drag: 8.5 }
export const SETTLE: Spring = { pull: 60, drag: 11 }
export const FOLLOW: Spring = { pull: 170, drag: 26 }

/** Degrees: `x` is rotateX, `y` is rotateY. The card rests flat, facing the viewer. */
export const REST = { x: 0, y: 0 }
export const TURNED = { x: 12, y: 21 }

export type Level = { roll: number; pitch: number; at: number }

const LEVEL_RESET_DEGREES = 40
const LEVEL_DRIFT_MILLISECONDS = 4000
const ROLL_LIMIT = 16
const PITCH_LIMIT = 11

const soft = (value: number, limit: number) => limit * Math.tanh(value / limit)

/** Left-right and front-back tilt in degrees, whichever way up the screen is. */
export function screenTilt(beta: number, gamma: number, angle: number): [number, number] {
    if (angle === 90) return [beta, -gamma]
    if (angle === 270) return [-beta, gamma]
    if (angle === 180) return [-gamma, -beta]
    return [gamma, beta]
}

/** The angle the phone is held at counts as level, and follows the hand over a few seconds. */
export function deviceLean(level: Level | null, roll: number, pitch: number, at: number) {
    const reset = !level || Math.abs(roll - level.roll) > LEVEL_RESET_DEGREES || Math.abs(pitch - level.pitch) > LEVEL_RESET_DEGREES
    const base: Level = reset ? { roll, pitch, at } : level
    const drift = 1 - Math.exp((base.at - at) / LEVEL_DRIFT_MILLISECONDS)
    const next: Level = {
        roll: base.roll + (roll - base.roll) * drift,
        pitch: base.pitch + (pitch - base.pitch) * drift,
        at,
    }
    return {
        level: next,
        y: soft((roll - next.roll) * 1.2, ROLL_LIMIT),
        x: soft((next.pitch - pitch) * 0.9, PITCH_LIMIT),
    }
}

/** The lean toward a pointer; `across` and `down` are its place on the card, each from 0 to 1. */
export function pointerLean(across: number, down: number) {
    return { x: (0.5 - down) * 14, y: (across - 0.5) * 18 }
}

/** Two decimals, with a zero printed as `0.00`. */
const fixed = (value: number) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2)

/**
 * The transforms of the card and of what follows its angle: the light on its edge, the shadow and the lifted text. `lift` is pixels per degree.
 * The edge light comes from the top left (-30 degrees on a flat card) and swings toward whichever edge the lean brings forward.
 */
export function layerTransforms(x: number, y: number, lift: number) {
    return {
        card: `rotateX(${fixed(x)}deg) rotateY(${fixed(y)}deg)`,
        rim: `rotate(${fixed(x * 1.5 - y * 2.5 - 30)}deg)`,
        shade: `translate3d(${fixed(y * -0.5)}%, ${fixed(10 + x * 0.5)}%, 0)`,
        text: `translate3d(${fixed(lift * y)}px, ${fixed(-lift * x)}px, 0)`,
    }
}
