import { describe, expect, it } from "vitest"
import { isCalm, MAX_CIRCLES, spawnCircles, stepPile, type Box, type Circle } from "./pile"
import type { RecapReaction } from "../types"

const walls: Box = { left: 0, top: 0, right: 390, bottom: 844 }
const pager: Box = { left: 120, top: 700, right: 270, bottom: 740 }

const reaction = (emoji: string, count: number): RecapReaction => ({ emoji, is_custom: 0, count })

/** Five seconds of 16 ms frames. */
function settle(circles: Circle[], obstacles: Box[]) {
    for (let frame = 0; frame < 5000 / 16; frame++) stepPile(circles, walls, obstacles, 0.016)
}

function largestOverlap(circles: Circle[]): number {
    let largest = 0
    circles.forEach((a, index) => circles.slice(index + 1).forEach((b) => {
        largest = Math.max(largest, a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y))
    }))
    return largest
}

function distanceToBox(circle: Circle, box: Box): number {
    const nearestX = Math.max(box.left, Math.min(box.right, circle.x))
    const nearestY = Math.max(box.top, Math.min(box.bottom, circle.y))
    return Math.hypot(circle.x - nearestX, circle.y - nearestY)
}

/** 40 circles in four rows of ten across the walls, with set sizes and sideways speeds. */
function gridOfCircles(): Circle[] {
    return Array.from({ length: 40 }, (_, index) => ({
        x: 20 + (index % 10) * 38,
        y: 30 + Math.floor(index / 10) * 40,
        vx: index % 2 ? 20 : -20,
        vy: 0,
        r: 14 + (index % 5) * 0.5,
        angle: 0,
        kind: 0,
        landed: false,
    }))
}

const circleAt = (x: number, y: number): Circle => ({ x, y, vx: 0, vy: 0, r: 14, angle: 0, kind: 0, landed: false })

describe("landing", () => {
    it("marks a circle landed when it reaches the floor, not before", () => {
        const circle = circleAt(100, 700)
        stepPile([circle], walls, [], 0.016)
        expect(circle.landed).toBe(false)
        settle([circle], [])
        expect(circle.landed).toBe(true)
    })

    it("marks a circle landed when it comes down on one that has", () => {
        const resting = { ...circleAt(100, walls.bottom - 14), landed: true }
        const above = circleAt(100, 700)
        for (let frame = 0; frame < 300 && !above.landed; frame++) stepPile([resting, above], walls, [], 0.016)
        expect(above.landed).toBe(true)
        expect(above.y).toBeLessThan(walls.bottom - above.r - 1)
    })

    it("leaves circles that meet in the air unlanded", () => {
        const circles = [circleAt(100, 100), circleAt(120, 100)]
        stepPile(circles, walls, [], 0.016)
        expect(circles.map((circle) => circle.landed)).toEqual([false, false])
    })
})

describe("stepPile", () => {
    it("settles 40 circles at rest without overlaps, inside the walls and clear of the obstacle", () => {
        const circles = gridOfCircles()
        settle(circles, [pager])
        expect(largestOverlap(circles)).toBeLessThanOrEqual(0.5)
        for (const circle of circles) {
            expect(circle.x - circle.r).toBeGreaterThanOrEqual(walls.left - 0.5)
            expect(circle.x + circle.r).toBeLessThanOrEqual(walls.right + 0.5)
            expect(circle.y - circle.r).toBeGreaterThanOrEqual(walls.top - 0.5)
            expect(circle.y + circle.r).toBeLessThanOrEqual(walls.bottom + 0.5)
            expect(distanceToBox(circle, pager)).toBeGreaterThanOrEqual(circle.r - 0.5)
        }
        expect(circles.some((circle) => distanceToBox(circle, pager) <= circle.r + 1)).toBe(true)
        expect(isCalm(circles)).toBe(true)
    })

    it("turns a circle as it rolls", () => {
        const circles = [{ x: 100, y: walls.bottom - 15, vx: 300, vy: 0, r: 15, angle: 0, kind: 0, landed: true }]
        stepPile(circles, walls, [], 0.016)
        expect(circles[0].angle).toBeGreaterThan(0)
    })
})

describe("spawnCircles", () => {
    it("gives one circle per reaction while the counts fit", () => {
        expect(spawnCircles([reaction("🎉", 41), reaction("🔥", 28), reaction("❤️", 17)], 1)).toHaveLength(86)
    })

    it("never returns more than the limit and gives every reaction at least one", () => {
        const reactions = [reaction("🎉", 5000), reaction("🔥", 1), reaction("❤️", 1), reaction("👀", 2), reaction("✅", 1)]
        const circles = spawnCircles(reactions, 1)
        expect(circles.length).toBeLessThanOrEqual(MAX_CIRCLES)
        reactions.forEach((_, kind) => expect(circles.some((circle) => circle.kind === kind)).toBe(true))
    })

    it("interleaves the kinds so they fall mixed", () => {
        const circles = spawnCircles([reaction("🎉", 3), reaction("🔥", 2)], 1)
        expect(circles.map((circle) => circle.kind)).toEqual([0, 1, 0, 1, 0])
    })

    const expectRadiiAround = (circles: Circle[], size: number) =>
        circles.forEach((circle) => {
            expect(circle.r).toBeGreaterThanOrEqual(size * 0.9)
            expect(circle.r).toBeLessThanOrEqual(size * 1.1)
        })

    it("draws a small pile with larger circles", () => {
        expectRadiiAround(spawnCircles([reaction("🎉", 16)], 10), 10 * Math.sqrt(45 / 16))
    })

    it("draws a full pile at the base radius", () => {
        expectRadiiAround(spawnCircles([reaction("🎉", 500)], 10), 10)
    })

    it("caps how much a tiny pile grows", () => {
        expectRadiiAround(spawnCircles([reaction("🎉", 3)], 10), 10 * 2.2)
    })
})
