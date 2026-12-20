import { panNames } from "../motion/pan"
import { createSpringLoop, TRAVEL, type SpringLoop } from "../motion/spring"
import { becomesLive, isNear, sheetPose, sheetRadius } from "./stack"
import type { Frame } from "../types"

type StackOptions = {
    scroller: HTMLElement
    thumb: () => HTMLElement | null
    frame: Frame
    /** The current sheet; `landed` is false for one a flight is passing over, which is reported again as landed if the flight ends on it. */
    onIndex: (index: number, landed: boolean) => void
    /** The indexes of the live sheets, each time one goes live or stops being live. */
    onLive: (indexes: number[]) => void
}

type SheetState = { element: HTMLElement; body: HTMLElement | null; dim: HTMLElement | null; live: boolean; radius: number; stopPan: () => void }

/** Base corner radius of an incoming sheet, in recap units. */
const BASE_RADIUS: Record<Frame, number> = { phone: 30, desktop: 36 }
const WHEEL_LOCK_MS = 520
const WHEEL_FRESH_MS = 140
const WHEEL_MIN_DELTA = 8
/** A flight this close to its sheet, in pixels, lands on it. */
const LANDING_DISTANCE = 0.5
const KEY_STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }

/** Takes a sheet as the DOM has it: one already live, from an earlier stack, keeps going. */
function adoptSheet(element: HTMLElement): SheetState {
    const live = element.classList.contains("live")
    return {
        element,
        body: element.querySelector<HTMLElement>(".sheet-body"),
        dim: element.querySelector<HTMLElement>(".sheet-dim"),
        live,
        radius: -1,
        stopPan: live ? panNames(element) : () => {},
    }
}

/** Positions the sheets from scroll progress and flies the scroller between them on a spring. */
export class SheetStack {
    private sheets: SheetState[]
    private vertical: boolean
    private size = 1
    private index = -1
    /** The last sheet reported as landed on. */
    private landed = -1
    private target = 0
    private flying = false
    private frameRequest = 0
    private wheelLock = 0
    private wheelAt = 0
    private wheelSize = 0
    private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    private loop: SpringLoop
    private resizeObserver: ResizeObserver
    private options: StackOptions

    constructor(options: StackOptions) {
        this.options = options
        this.vertical = options.frame === "phone"
        this.sheets = [...options.scroller.querySelectorAll<HTMLElement>(".sheet")].map(adoptSheet)
        this.loop = createSpringLoop(LANDING_DISTANCE, ([position]) => this.paintFlight(position))
        this.resizeObserver = new ResizeObserver(this.onResize)
    }

    start(index: number) {
        const { scroller } = this.options
        scroller.addEventListener("scroll", this.onScroll, { passive: true })
        scroller.addEventListener("pointerdown", this.endFlight, { passive: true })
        scroller.addEventListener("wheel", this.onWheel, { passive: false })
        document.addEventListener("keydown", this.onKeyDown)
        this.resizeObserver.observe(scroller)
        this.measure()
        this.jumpTo(Math.min(index, this.sheets.length - 1))
    }

    /** Leaves the `live` classes in place, so a stack rebuilt over the same sheets carries on without restarting them. */
    destroy() {
        const { scroller } = this.options
        this.endFlight()
        cancelAnimationFrame(this.frameRequest)
        scroller.removeEventListener("scroll", this.onScroll)
        scroller.removeEventListener("pointerdown", this.endFlight)
        scroller.removeEventListener("wheel", this.onWheel)
        document.removeEventListener("keydown", this.onKeyDown)
        this.resizeObserver.disconnect()
        this.sheets.forEach((sheet) => sheet.stopPan())
    }

    /** Springs to a sheet, keeping the current velocity when a flight is already under way. */
    go(index: number) {
        const target = Math.min(this.sheets.length - 1, Math.max(0, index))
        if (this.reducedMotion.matches) return this.jumpTo(target)
        if (!this.flying) this.loop.jump([this.readPosition()])
        this.flying = true
        this.target = target
        this.options.scroller.style.scrollSnapType = "none"
        this.loop.aim([target * this.size], TRAVEL)
    }

    /** Previous and next, counted from where a flight is heading. */
    step(delta: number) {
        this.go(this.heading() + delta)
    }

    private heading(): number {
        return this.flying ? this.target : Math.round(this.readPosition() / this.size)
    }

    private jumpTo(index: number) {
        this.endFlight()
        this.setPosition(index * this.size)
        this.render(index)
    }

    /** The spring's last frame is the sheet's own position, which ends the flight. */
    private paintFlight(position: number) {
        if (position === this.target * this.size) this.endFlight()
        this.setPosition(position)
        this.render(position / this.size)
    }

    /** Hands the scroller back to native scrolling and snapping. A flight that ends on a sheet it was passing lands on it. */
    private endFlight = () => {
        this.loop.stop()
        this.flying = false
        this.options.scroller.style.scrollSnapType = ""
        if (this.index === this.landed) return
        this.landed = this.index
        this.options.onIndex(this.index, true)
    }

    /** The exact size: a rounded one drifts a little further from the snap points with every sheet. */
    private measure() {
        const box = this.options.scroller.getBoundingClientRect()
        this.size = (this.vertical ? box.height : box.width) || 1
    }

    private readPosition(): number {
        const { scroller } = this.options
        return this.vertical ? scroller.scrollTop : scroller.scrollLeft
    }

    private setPosition(value: number) {
        const { scroller } = this.options
        if (this.vertical) scroller.scrollTop = value
        else scroller.scrollLeft = value
    }

    private translate(pixels: number): string {
        return this.vertical ? `translate3d(0, ${pixels.toFixed(2)}px, 0)` : `translate3d(${pixels.toFixed(2)}px, 0, 0)`
    }

    /** Places every sheet for a fractional index: the next one rides in while the one under it sinks back. */
    private render(at: number) {
        const last = this.sheets.length - 1
        const progress = Math.min(last, Math.max(0, at))
        this.sheets.forEach((sheet, index) => this.place(sheet, index, index - progress))
        const thumb = this.options.thumb()
        if (thumb) thumb.style.transform = this.vertical ? `translate3d(0, calc(var(--cell) * ${progress.toFixed(4)}), 0)` : `translate3d(calc(var(--cell) * ${progress.toFixed(4)}), 0, 0)`
        const index = Math.round(progress)
        if (index !== this.index) this.changeIndex(index)
    }

    /** Marks the current sheet. Focus inside a sheet follows it, so it never stays in a hidden one. */
    private changeIndex(index: number) {
        this.index = index
        this.sheets.forEach((sheet, at) => sheet.element.classList.toggle("current", at === index))
        const focusInside = this.sheets.some((sheet) => sheet.element.contains(document.activeElement))
        if (focusInside) this.sheets[index].element.focus({ preventScroll: true })
        const landed = !this.flying || index === this.target
        if (landed) this.landed = index
        this.options.onIndex(index, landed)
    }

    private place(sheet: SheetState, index: number, offset: number) {
        const near = isNear(offset)
        sheet.element.classList.toggle("near", near)
        if (!sheet.live && becomesLive(offset)) this.setLive(sheet, true)
        else if (sheet.live && !near) this.setLive(sheet, false)
        if (!near) return
        const pose = sheetPose(offset, this.size, this.reducedMotion.matches)
        sheet.element.style.transform = `${this.translate(pose.shift)} scale(${pose.scale.toFixed(4)})`
        if (sheet.body) sheet.body.style.transform = pose.bodyShift ? this.translate(pose.bodyShift) : ""
        if (sheet.dim) sheet.dim.style.opacity = pose.dim.toFixed(3)
        this.round(sheet, Math.round(BASE_RADIUS[this.options.frame] * sheetRadius(offset, index)))
    }

    /** Rounds the leading corners; written only when the rounded value changes. */
    private round(sheet: SheetState, radius: number) {
        if (radius === sheet.radius) return
        sheet.radius = radius
        const corner = `calc(var(--u) * ${radius})`
        sheet.element.style.borderRadius = this.vertical ? `${corner} ${corner} 0 0` : `${corner} 0 0 ${corner}`
    }

    /** The `live` class starts a sheet's entrances and ambient motion; removing it resets them while hidden. */
    private setLive(sheet: SheetState, live: boolean) {
        if (sheet.live === live) return
        sheet.live = live
        sheet.element.classList.toggle("live", live)
        sheet.stopPan()
        sheet.stopPan = live ? panNames(sheet.element) : () => {}
        this.options.onLive(this.sheets.flatMap((each, index) => (each.live ? [index] : [])))
    }

    private onScroll = () => {
        if (this.flying || this.frameRequest) return
        this.frameRequest = requestAnimationFrame(() => {
            this.frameRequest = 0
            if (!this.flying) this.render(this.readPosition() / this.size)
        })
    }

    private onResize = () => {
        const index = Math.max(0, this.index)
        this.endFlight()
        this.measure()
        this.setPosition(index * this.size)
        this.render(index)
    }

    /** On desktop a wheel notch moves one sheet; a sideways trackpad swipe scrolls natively. */
    private onWheel = (event: WheelEvent) => {
        if (this.vertical || event.ctrlKey) return
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return this.endFlight()
        event.preventDefault()
        const now = performance.now()
        const amount = Math.abs(event.deltaY)
        // A new notch: a pause since the last event, or a jump in size that inertia's fading tail cannot make.
        const fresh = now - this.wheelAt > WHEEL_FRESH_MS || amount > this.wheelSize * 1.5 + 4
        this.wheelAt = now
        this.wheelSize = amount
        if (now < this.wheelLock || amount < WHEEL_MIN_DELTA || !fresh) return
        this.wheelLock = now + WHEEL_LOCK_MS
        this.step(Math.sign(event.deltaY))
    }

    private onKeyDown = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null
        if (target?.closest?.("input, textarea, select, [contenteditable]") || event.metaKey || event.ctrlKey || event.altKey) return
        // A dialog opened over the recap, such as the media viewer, hides the recap from the page. The keys are then the dialog's.
        if (this.options.scroller.closest('[aria-hidden="true"]')) return
        const step = KEY_STEPS[event.key]
        const destination = step ? this.heading() + step : event.key === "Home" ? 0 : event.key === "End" ? this.sheets.length - 1 : null
        if (destination === null) return
        event.preventDefault()
        this.go(destination)
    }
}
