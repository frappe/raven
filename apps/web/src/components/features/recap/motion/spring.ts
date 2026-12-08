export type Spring = { pull: number; drag: number }
export type SpringState = { value: number; velocity: number }

const TRAVEL_RATE = (2 * Math.PI) / 0.62
const MAX_STEP_SECONDS = 0.032
const FIRST_FRAME_SECONDS = 0.016

/** Critically damped, so it never overshoots: pull = rate^2, drag = 2 * rate. */
export const TRAVEL: Spring = { pull: TRAVEL_RATE ** 2, drag: 2 * TRAVEL_RATE }

/** Semi-implicit Euler; long steps are clamped so a stalled frame cannot blow the spring up. */
export function stepSpring(state: SpringState, goal: number, spring: Spring, seconds: number): SpringState {
    const step = Math.min(seconds, MAX_STEP_SECONDS)
    const velocity = state.velocity + (spring.pull * (goal - state.value) - spring.drag * state.velocity) * step
    return { value: state.value + velocity * step, velocity }
}

export type SpringLoop = {
    aim(goal: number): void
    jump(value: number): void
    stop(): void
}

/** Springs a value toward a goal, one frame at a time; within `arrival` of the goal, the last frame paints the goal itself. */
export function createSpringLoop(spring: Spring, arrival: number, paint: (value: number) => void): SpringLoop {
    let state: SpringState = { value: 0, velocity: 0 }
    let goal = 0
    let request = 0
    let previousMilliseconds: number | null = null

    const frame = (milliseconds: number) => {
        const seconds = previousMilliseconds === null ? FIRST_FRAME_SECONDS : (milliseconds - previousMilliseconds) / 1000
        previousMilliseconds = milliseconds
        state = stepSpring(state, goal, spring, seconds)
        const arrived = Math.abs(goal - state.value) < arrival
        if (arrived) state = { value: goal, velocity: 0 }
        request = arrived ? 0 : requestAnimationFrame(frame)
        paint(state.value)
    }

    const stop = () => {
        cancelAnimationFrame(request)
        request = 0
    }

    return {
        aim(nextGoal) {
            goal = nextGoal
            if (request) return
            previousMilliseconds = null
            request = requestAnimationFrame(frame)
        },
        jump(value) {
            stop()
            state = { value, velocity: 0 }
            goal = value
        },
        stop,
    }
}
