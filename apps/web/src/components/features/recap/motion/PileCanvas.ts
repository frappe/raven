import type { RecapReaction } from "../types"
import type { Box } from "./pile"
import { badgeSpouts, drawPile, drawSprite, loadImages } from "./pileDrawing"
import { PileRun } from "./pileRun"

type PileOptions = {
    canvas: HTMLCanvasElement
    reactions: RecapReaction[]
    /** One per reaction, in the same order: each reaction's circles drop from under its badge. */
    badges: HTMLElement[]
    /** Circles land on this element rather than cover it. */
    obstacle: HTMLElement | null
    /** The share of each reaction's circles released so far, and the share of all of them. */
    onProgress: (kindShares: number[], share: number) => void
    /** Circles have landed since the last call. */
    onLand: () => void
}

const START_DELAY_MS = 900
const DEADLINE_MS = 5000
const MAX_FRAME_SECONDS = 0.034
const FINISH_FRAME_SECONDS = 1 / 60
/** Landings closer together than this are reported as one. */
const LANDING_GAP_MS = 40

/**
 * One playthrough of the pile on a canvas: make a new instance to play it again.
 * It stops by five seconds after start(), drawing the simulation's state at that point.
 */
export class PileCanvas {
    private options: PileOptions
    private context: CanvasRenderingContext2D | null
    private images = new Map<string, HTMLImageElement>()
    private sprites: HTMLCanvasElement[] = []
    private run: PileRun | null = null
    private ratio = 1
    /** Stopped, ended by a size change, or given up at the deadline before the pile could start. */
    private halted = false
    private observed = false
    private timers: number[] = []
    private request = 0
    private previous = 0
    private landedCount = 0
    private landingReportedAt = 0
    private resizeObserver = new ResizeObserver(() => this.onResize())

    constructor(options: PileOptions) {
        this.options = options
        this.context = options.canvas.getContext("2d")
    }

    start() {
        this.options.onProgress(this.options.reactions.map(() => 0), 0)
        const ready = loadImages(this.options.reactions, this.images)
        this.timers.push(window.setTimeout(() => ready.then(() => this.play()), START_DELAY_MS))
        this.timers.push(window.setTimeout(() => this.finish(), DEADLINE_MS))
        this.resizeObserver.observe(this.options.canvas)
    }

    /** Ends the pile: the canvas clears and the counts show their final values. */
    stop() {
        this.halted = true
        this.run = null
        this.timers.forEach((timer) => clearTimeout(timer))
        cancelAnimationFrame(this.request)
        this.resizeObserver.disconnect()
        this.images.forEach((image) => { image.src = "" })
        this.context?.clearRect(0, 0, this.options.canvas.width, this.options.canvas.height)
        this.land()
    }

    private play() {
        const { canvas } = this.options
        if (this.halted || !canvas.clientWidth || !canvas.clientHeight) return
        this.prepare()
        this.previous = performance.now()
        this.request = requestAnimationFrame(this.tick)
    }

    /** Sizes the canvas, measures the badges and the obstacle, and draws one sprite per reaction. */
    private prepare() {
        const { canvas, reactions, badges, obstacle } = this.options
        const style = getComputedStyle(canvas)
        const walls = { left: 0, top: 0, right: canvas.clientWidth, bottom: canvas.clientHeight }
        const { spouts, block } = badgeSpouts(badges, canvas.offsetParent)
        const obstacles = obstacle ? [block, this.obstacleBox(obstacle, walls)] : [block]
        // The canvas's font size is the base circle radius.
        const run = new PileRun(reactions, walls, obstacles, parseFloat(style.fontSize), spouts)
        this.ratio = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.round(walls.right * this.ratio)
        canvas.height = Math.round(walls.bottom * this.ratio)
        this.sprites = reactions.map(({ emoji }) => drawSprite(this.images.get(emoji) ?? emoji, run.largestRadius, this.ratio, style.fontFamily, style.color))
        this.run = run
    }

    /** The obstacle's box in canvas pixels, reaching down to the floor so nothing wedges under it. */
    private obstacleBox(obstacle: HTMLElement, walls: Box): Box {
        const frame = this.options.canvas.getBoundingClientRect()
        const box = obstacle.getBoundingClientRect()
        return { left: box.left - frame.left, top: box.top - frame.top, right: box.right - frame.left, bottom: walls.bottom }
    }

    private tick = (time: number) => {
        if (!this.run) return
        const seconds = Math.min(MAX_FRAME_SECONDS, Math.max(0, (time - this.previous) / 1000))
        if (this.run.advance(seconds)) this.report()
        this.reportLandings(time)
        this.previous = time
        this.draw()
        if (this.run.settled()) return
        this.request = requestAnimationFrame(this.tick)
    }

    /** At the deadline the rest of the simulation runs at once and its state is drawn; without a pile yet, the counts land. */
    private finish() {
        cancelAnimationFrame(this.request)
        const run = this.run
        if (!run) {
            this.halted = true
            return this.land()
        }
        while (!run.settled()) run.advance(FINISH_FRAME_SECONDS)
        this.report()
        this.draw()
    }

    /** The observer's first call reports the size it started with; any later one ends the pile. */
    private onResize() {
        if (this.observed) return this.stop()
        this.observed = true
    }

    private draw() {
        if (this.context && this.run) drawPile(this.context, this.run.falling, this.sprites, this.run.largestRadius, this.ratio)
    }

    private report() {
        if (this.run) this.options.onProgress(this.run.kindShares(), this.run.share())
    }

    private reportLandings(time: number) {
        const landedCount = this.run?.landedCount() ?? 0
        if (landedCount > this.landedCount && time - this.landingReportedAt >= LANDING_GAP_MS) {
            this.landingReportedAt = time
            this.options.onLand()
        }
        this.landedCount = landedCount
    }

    private land() {
        this.options.onProgress(this.options.reactions.map(() => 1), 1)
    }
}
