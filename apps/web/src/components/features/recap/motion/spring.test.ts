import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TRAVEL, createSpringLoop, stepSpring, type SpringState } from "./spring"

const FRAME_SECONDS = 0.016
const ARRIVAL = 0.001

describe("stepSpring", () => {
    it("travel reaches the goal within 2 seconds without overshooting", () => {
        let state: SpringState = { value: 0, velocity: 0 }
        let peak = 0
        for (let elapsed = 0; elapsed < 2; elapsed += FRAME_SECONDS) {
            state = stepSpring(state, 1, TRAVEL, FRAME_SECONDS)
            peak = Math.max(peak, state.value)
        }
        expect(Math.abs(state.value - 1)).toBeLessThan(0.01)
        expect(peak).toBeLessThanOrEqual(1)
    })

    it("clamps a long step so the value stays bounded", () => {
        const state = stepSpring({ value: 0, velocity: 0 }, 1, TRAVEL, 1)
        expect(Math.abs(state.value)).toBeLessThanOrEqual(2)
    })
})

describe("createSpringLoop", () => {
    let queue: Map<number, FrameRequestCallback>
    let nextHandle: number

    beforeEach(() => {
        queue = new Map()
        nextHandle = 1
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
            queue.set(nextHandle, callback)
            return nextHandle++
        })
        vi.stubGlobal("cancelAnimationFrame", (handle: number) => queue.delete(handle))
    })
    afterEach(() => vi.unstubAllGlobals())

    function flushFrames(count: number, startMilliseconds = 0) {
        for (let frame = 0; frame < count; frame++) {
            const pending = [...queue.values()]
            queue.clear()
            pending.forEach((callback) => callback(startMilliseconds + frame * 16))
        }
    }

    it("finishes on the goal itself and stops painting, and aim restarts it", () => {
        const paint = vi.fn()
        const loop = createSpringLoop(ARRIVAL, paint)
        loop.aim([1], TRAVEL)
        flushFrames(400)
        expect(paint).toHaveBeenLastCalledWith([1], [0])
        expect(queue.size).toBe(0)
        const paintsOnArrival = paint.mock.calls.length
        flushFrames(5, 10000)
        expect(paint).toHaveBeenCalledTimes(paintsOnArrival)
        loop.aim([0], TRAVEL)
        expect(queue.size).toBe(1)
        flushFrames(1, 20000)
        expect(paint).toHaveBeenCalledTimes(paintsOnArrival + 1)
    })

    it("re-aiming mid-flight keeps a single pending frame and the velocity", () => {
        const paint = vi.fn()
        const loop = createSpringLoop(ARRIVAL, paint)
        loop.aim([1], TRAVEL)
        flushFrames(5)
        const before = paint.mock.lastCall?.[0][0]
        expect(paint.mock.lastCall?.[1][0]).toBeGreaterThan(0)
        loop.aim([0], TRAVEL)
        expect(queue.size).toBe(1)
        flushFrames(1, 80)
        expect(paint.mock.lastCall?.[0][0]).toBeGreaterThan(before)
    })

    it("jump moves the value without painting, and the next flight starts from it", () => {
        const paint = vi.fn()
        const loop = createSpringLoop(ARRIVAL, paint)
        loop.aim([5], TRAVEL)
        flushFrames(1)
        paint.mockClear()
        loop.jump([3])
        expect(paint).not.toHaveBeenCalled()
        expect(queue.size).toBe(0)
        loop.aim([3], TRAVEL)
        flushFrames(1)
        expect(paint).toHaveBeenLastCalledWith([3], [0])
    })

    it("stop cancels the pending frame", () => {
        const loop = createSpringLoop(ARRIVAL, vi.fn())
        loop.aim([1], TRAVEL)
        loop.stop()
        expect(queue.size).toBe(0)
    })

    it("paint can stop the loop", () => {
        const loop = createSpringLoop(ARRIVAL, () => loop.stop())
        loop.aim([1], TRAVEL)
        flushFrames(1)
        expect(queue.size).toBe(0)
    })

    it("springs two values independently and lands both on their goals", () => {
        const paint = vi.fn()
        const loop = createSpringLoop(ARRIVAL, paint)
        loop.aim([1, -4], TRAVEL)
        flushFrames(400)
        expect(paint).toHaveBeenLastCalledWith([1, -4], [0, 0])
        expect(queue.size).toBe(0)
    })

    it("lets an underdamped spring overshoot instead of landing at the crossing", () => {
        const paint = vi.fn()
        // Wide enough that a frame lands inside it while the value is still crossing at speed.
        const loop = createSpringLoop(0.5, paint)
        loop.jump([21])
        loop.aim([-9], { pull: 34, drag: 8.5 })
        flushFrames(600)
        const painted = paint.mock.calls.map(([values]) => values[0])
        expect(Math.min(...painted)).toBeLessThan(-9)
        expect(painted[painted.length - 1]).toBe(-9)
        expect(queue.size).toBe(0)
    })
})
