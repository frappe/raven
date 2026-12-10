import { describe, expect, it } from "vitest"
import { deviceLean, layerTransforms, pointerLean, screenTilt, type Level } from "./tilt"

describe("screenTilt", () => {
    it("maps the reading to the screen's orientation", () => {
        expect(screenTilt(10, 20, 0)).toEqual([20, 10])
        expect(screenTilt(10, 20, 90)).toEqual([10, -20])
        expect(screenTilt(10, 20, 270)).toEqual([-10, 20])
        expect(screenTilt(10, 20, 180)).toEqual([-20, -10])
    })
})

describe("deviceLean", () => {
    it("leans up to its limits and never past them", () => {
        const level: Level = { roll: 0, pitch: 0, at: 0 }
        for (const reading of [10, 25, 39, -39]) {
            const lean = deviceLean(level, reading, reading, 0)
            expect(Math.abs(lean.y)).toBeLessThanOrEqual(16)
            expect(Math.abs(lean.x)).toBeLessThanOrEqual(11)
        }
        const far = deviceLean(level, 39, 39, 0)
        expect(far.y).toBeGreaterThan(15)
        expect(far.x).toBeLessThan(-10)
    })

    it("treats a reading held 10 degrees off for 20 seconds as level", () => {
        const first = deviceLean(null, 0, 0, 0)
        const held = deviceLean(first.level, 10, 10, 20000)
        expect(Math.abs(held.y)).toBeLessThan(1)
        expect(Math.abs(held.x)).toBeLessThan(1)
    })

    it("starts a new level after a 45 degree jump", () => {
        const first = deviceLean(null, 0, 0, 0)
        const jumped = deviceLean(first.level, 45, 0, 100)
        expect(jumped.level).toEqual({ roll: 45, pitch: 0, at: 100 })
        expect(jumped).toMatchObject({ x: 0, y: 0 })
    })
})

describe("pointerLean", () => {
    it("is flat at the middle of the card", () => {
        expect(pointerLean(0.5, 0.5)).toEqual({ x: 0, y: 0 })
    })

    it("turns toward the pointer", () => {
        expect(pointerLean(1, 0)).toEqual({ x: 7, y: 9 })
    })
})

describe("layerTransforms", () => {
    it("lifts the text by nothing when the card is flat", () => {
        expect(layerTransforms(0, 0, 2).text).toBe("translate3d(0.00px, 0.00px, 0)")
    })

    it("writes the four layer transforms", () => {
        expect(layerTransforms(2, 4, 1)).toEqual({
            card: "rotateX(2.00deg) rotateY(4.00deg)",
            rim: "rotate(-37.00deg)",
            shade: "translate3d(-2.00%, 11.00%, 0)",
            text: "translate3d(4.00px, -2.00px, 0)",
        })
    })
})
