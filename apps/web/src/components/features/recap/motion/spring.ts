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
    aim(goals: number[], spring: Spring): void
    jump(values: number[]): void
    stop(): void
}

/** A spring that overshoots crosses its goal at speed, so rest needs both nearness and slowness. */
const REST_SPEED_PER_ARRIVAL = 20

/**
 * Springs several values toward their goals, one frame at a time, painting each value and its velocity per second.
 * The resting frame paints the goals themselves, at no velocity.
 */
export function createSpringLoop(arrival: number, paint: (values: number[], velocities: number[]) => void): SpringLoop {
    let states: SpringState[] = []
    let goals: number[] = []
    let spring: Spring = TRAVEL
    let request = 0
    let previousMilliseconds: number | null = null

    const isResting = () =>
        states.every((state, index) => Math.abs(goals[index] - state.value) < arrival && Math.abs(state.velocity) < arrival * REST_SPEED_PER_ARRIVAL)

    const frame = (milliseconds: number) => {
        const seconds = previousMilliseconds === null ? FIRST_FRAME_SECONDS : (milliseconds - previousMilliseconds) / 1000
        previousMilliseconds = milliseconds
        states = states.map((state, index) => stepSpring(state, goals[index], spring, seconds))
        const resting = isResting()
        if (resting) states = goals.map((goal) => ({ value: goal, velocity: 0 }))
        request = resting ? 0 : requestAnimationFrame(frame)
        paint(states.map((state) => state.value), states.map((state) => state.velocity))
    }

    const stop = () => {
        cancelAnimationFrame(request)
        request = 0
    }

    return {
        aim(nextGoals, nextSpring) {
            goals = nextGoals
            spring = nextSpring
            states = nextGoals.map((_, index) => states[index] ?? { value: 0, velocity: 0 })
            if (request) return
            previousMilliseconds = null
            request = requestAnimationFrame(frame)
        },
        jump(values) {
            stop()
            states = values.map((value) => ({ value, velocity: 0 }))
            goals = values
        },
        stop,
    }
}
