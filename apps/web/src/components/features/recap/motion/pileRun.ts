import type { RecapReaction } from "../types"
import { isCalm, spawnCircles, stepPile, type Box, type Circle } from "./pile"

/** Where a reaction's circles come out: the middle of a span `width` wide at height `y`. */
export type Spout = { x: number; y: number; width: number }

const RELEASE_SECONDS = 2.4
/** After the releases the pile cools: every speed is scaled down smoothly to zero between these two times. */
const COOL_FROM_SECONDS = 2.9
const COOL_UNTIL_SECONDS = 3.7
/** A pile that stays calm for this many `settled()` calls in a row ends before cooling does. */
const CALM_FRAMES = 30

/** One playthrough of the pile on simulated time: circles leave their spouts one by one, then cool to a stop. */
export class PileRun {
    readonly falling: Circle[] = []
    readonly largestRadius: number
    private pending: Circle[]
    private perKind: number[]
    private released: number[]
    private untilRelease = 0
    private clock = 0
    private calmFrames = 0
    private walls: Box
    private obstacles: Box[]
    private spouts: Spout[]

    /** `spouts` holds one per reaction, in the same order; `radius` is the base circle radius in pixels. */
    constructor(reactions: RecapReaction[], walls: Box, obstacles: Box[], radius: number, spouts: Spout[]) {
        this.walls = walls
        this.obstacles = obstacles
        this.spouts = spouts
        this.pending = spawnCircles(reactions, radius)
        this.perKind = reactions.map((_, kind) => this.pending.filter((circle) => circle.kind === kind).length)
        this.released = reactions.map(() => 0)
        this.largestRadius = Math.max(...this.pending.map((circle) => circle.r))
    }

    /** Releases every circle within RELEASE_SECONDS of simulated time, then steps and cools the pile; true when a circle came out. */
    advance(seconds: number): boolean {
        const step = Math.min(seconds, COOL_UNTIL_SECONDS - this.clock)
        if (!(step > 0)) return false
        const before = this.falling.length
        this.untilRelease -= step
        while (this.pending.length && this.untilRelease <= 0) {
            this.release()
            this.untilRelease += RELEASE_SECONDS / (this.pending.length + this.falling.length)
        }
        stepPile(this.falling, this.walls, this.obstacles, step)
        this.cool(this.clock, this.clock + step)
        this.clock += step
        return this.falling.length > before
    }

    /** True once cooling has finished, or after CALM_FRAMES calls in a row with every circle out and at rest. */
    settled(): boolean {
        this.calmFrames = !this.pending.length && isCalm(this.falling) ? this.calmFrames + 1 : 0
        return this.clock >= COOL_UNTIL_SECONDS || this.calmFrames > CALM_FRAMES
    }

    /** The share of each reaction's circles released so far. */
    kindShares(): number[] {
        return this.released.map((count, kind) => count / this.perKind[kind])
    }

    /** The share of all circles released so far. */
    share(): number {
        return this.falling.length / (this.falling.length + this.pending.length)
    }

    /** How many circles have come down on the floor or the pile. */
    landedCount(): number {
        return this.falling.filter((circle) => circle.landed).length
    }

    /** Scales every speed so that, over the cooling window, it falls along `warmth` to zero. */
    private cool(from: number, to: number) {
        const kept = to >= COOL_UNTIL_SECONDS ? 0 : warmth(to) / warmth(from)
        if (kept === 1) return
        for (const circle of this.falling) {
            circle.vx *= kept
            circle.vy *= kept
        }
    }

    private release() {
        const circle = this.pending.shift()
        if (!circle) return
        const spout = this.spouts[circle.kind]
        // Anywhere across the spout, just clear of its edge, so circles released close together overlap less.
        circle.x = spout.x + (Math.random() - 0.5) * Math.max(circle.r, spout.width - circle.r)
        circle.y = spout.y + circle.r
        this.falling.push(circle)
        this.released[circle.kind]++
    }
}

/** 1 before cooling, 0 after it, easing between the two. */
function warmth(seconds: number): number {
    const progress = Math.min(1, Math.max(0, (seconds - COOL_FROM_SECONDS) / (COOL_UNTIL_SECONDS - COOL_FROM_SECONDS)))
    return 1 - progress * progress * (3 - 2 * progress)
}
