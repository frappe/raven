import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MAX_CIRCLES, type Box, type Circle } from "./pile"
import { PileRun, type Spout } from "./pileRun"
import type { RecapReaction } from "../types"

/** A seeded stand-in for Math.random, so each run is the same. */
function seededRandom(seed: number): () => number {
    let state = seed
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296
    }
}

beforeEach(() => { vi.spyOn(Math, "random").mockImplementation(seededRandom(7)) })
afterEach(() => { vi.restoreAllMocks() })

const reactions: RecapReaction[] = [{ emoji: "🎉", is_custom: 0, count: 40 }, { emoji: "🔥", is_custom: 0, count: 30 }, { emoji: "❤️", is_custom: 0, count: 20 }]

/** Badges and walls as each frame lays them out, with the badge block as a ceiling and, on desktop, the pager. */
const FRAMES: Record<string, { walls: Box; radius: number; spouts: Spout[]; obstacles: Box[] }> = {
    phone: {
        walls: { left: 0, top: 0, right: 390, bottom: 844 },
        radius: 13,
        spouts: [62, 140, 215].map((x) => ({ x, y: 432, width: 72 })),
        obstacles: [{ left: 26, top: 397, right: 250, bottom: 432 }],
    },
    desktop: {
        walls: { left: 0, top: 0, right: 1440, bottom: 900 },
        radius: 18,
        spouts: [843, 927, 1011].map((x) => ({ x, y: 538, width: 75 })),
        obstacles: [{ left: 806, top: 497, right: 1050, bottom: 538 }, { left: 630, top: 830, right: 810, bottom: 900 }],
    },
}

function deepestOverlap(circles: Circle[]): number {
    let deepest = 0
    circles.forEach((a, index) => circles.slice(index + 1).forEach((b) => { deepest = Math.max(deepest, a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y)) }))
    return deepest
}

describe("PileRun", () => {
    for (const [name, frame] of Object.entries(FRAMES)) {
        it(`brings the most circles there can be to a stop at 3.7 s on the ${name} frame, none ever above its spout`, () => {
            const run = new PileRun(reactions, frame.walls, frame.obstacles, frame.radius, frame.spouts)
            let highest = Infinity
            for (let seconds = 0; seconds < 3.7 - 1e-9; seconds += 0.016) {
                expect(run.settled()).toBe(false)
                run.advance(0.016)
                for (const circle of run.falling) highest = Math.min(highest, circle.y - frame.spouts[0].y)
            }
            expect(run.settled()).toBe(true)
            expect(run.falling).toHaveLength(MAX_CIRCLES)
            expect(run.falling.every((circle) => circle.vx === 0 && circle.vy === 0)).toBe(true)
            expect(highest).toBeGreaterThanOrEqual(0)
            expect(deepestOverlap(run.falling)).toBeLessThanOrEqual(0.5)
            const resting = run.falling.map(({ x, y }) => ({ x, y }))
            expect(run.advance(0.016)).toBe(false)
            expect(run.falling.map(({ x, y }) => ({ x, y }))).toEqual(resting)
        })
    }

    it("counts no landing before a circle is down and every circle once the pile has stopped", () => {
        const frame = FRAMES.phone
        const run = new PileRun(reactions, frame.walls, frame.obstacles, frame.radius, frame.spouts)
        run.advance(0.016)
        expect(run.landedCount()).toBe(0)
        while (!run.settled()) run.advance(0.016)
        expect(run.landedCount()).toBe(run.falling.length)
    })

    it("ends early once a pile stays calm", () => {
        const frame = FRAMES.desktop
        const run = new PileRun([{ emoji: "👍", is_custom: 0, count: 1 }], frame.walls, frame.obstacles, frame.radius, frame.spouts)
        let seconds = 0
        for (; seconds < 3.7 && !run.settled(); seconds += 0.016) run.advance(0.016)
        expect(seconds).toBeLessThan(3.7)
    })

    it("has released every circle once the release window has passed", () => {
        const frame = FRAMES.phone
        const run = new PileRun(reactions, frame.walls, frame.obstacles, frame.radius, frame.spouts)
        expect(run.share()).toBe(0)
        for (let seconds = 0; seconds < 2.45; seconds += 0.016) run.advance(0.016)
        expect(run.share()).toBe(1)
        expect(run.kindShares()).toEqual([1, 1, 1])
        expect(run.falling).toHaveLength(MAX_CIRCLES)
    })
})
