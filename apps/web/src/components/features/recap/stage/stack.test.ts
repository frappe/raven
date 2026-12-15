import { describe, expect, it } from "vitest"
import { becomesLive, isNear, sheetPose, sheetRadius } from "./stack"

describe("sheetPose", () => {
    it("rides an incoming sheet in one to one with the scroll, its body at a fifth of that", () => {
        expect(sheetPose(1, 800, false).shift).toBe(800)
        expect(sheetPose(0.5, 800, false).bodyShift).toBe(80)
    })

    it("sinks a covered sheet back and dims it", () => {
        const pose = sheetPose(-1, 800, false)
        expect(pose.scale).toBeCloseTo(0.94)
        expect(pose.shift).toBeCloseTo(-40)
        expect(pose.dim).toBeCloseTo(0.72)
    })

    it("under reduced motion keeps a covered sheet still but dimmed, and an incoming sheet's body with it", () => {
        expect(sheetPose(-1, 800, true)).toMatchObject({ scale: 1, shift: 0, dim: 0.72 })
        expect(sheetPose(0.5, 800, true)).toMatchObject({ shift: 400, bodyShift: 0 })
    })
})

describe("isNear and becomesLive", () => {
    it("treats a sheet within one step as near", () => {
        expect(isNear(0.99)).toBe(true)
        expect(isNear(-1)).toBe(false)
        expect(isNear(0.9995)).toBe(false)
    })

    it("makes a sheet live under half a step away", () => {
        expect(becomesLive(0.49)).toBe(true)
        expect(becomesLive(0.5)).toBe(false)
        expect(becomesLive(-0.3)).toBe(true)
    })
})

describe("sheetRadius", () => {
    it("never rounds the first sheet", () => {
        expect(sheetRadius(0.5, 0)).toBe(0)
    })

    it("rounds an incoming sheet fully from a seventh of the way out and squares it as it lands", () => {
        expect(sheetRadius(1, 2)).toBe(1)
        expect(sheetRadius(0.07, 1)).toBeCloseTo(0.49)
        expect(sheetRadius(0, 1)).toBe(0)
        expect(sheetRadius(-0.5, 1)).toBe(0)
    })
})
