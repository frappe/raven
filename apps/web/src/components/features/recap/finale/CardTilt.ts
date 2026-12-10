import { createSpringLoop, type Spring } from "../motion/spring"
import { nativePlatform } from "../../../../native/platform"
import { FOLLOW, REST, SETTLE, TURN, TURNED, deviceLean, layerTransforms, pointerLean, screenTilt, type Level } from "../motion/tilt"

type Lean = { x: number; y: number }
/** A deviceorientation reading; a device without the sensor reports null. */
type Reading = { beta: number | null; gamma: number | null }

/** Degrees close enough for the spring to call the card still. */
const ARRIVAL = 0.02
const TURN_DELAY_MS = 200
/** A phone reading that moves the goal less than this, in degrees, is ignored. */
const DEVICE_STEP = 0.05
/** Degrees a second: faster than this, the card counts as moving. */
const MOVING_SPEED = 3
/** Pixels the text lifts per degree of lean, per pixel of card width. */
const LIFT_PER_WIDTH = 0.001

/** The share card's lean: it turns in to rest on start(), then follows the pointer, a finger or the phone's tilt. */
export class CardTilt {
    private wrap: HTMLElement
    private card: HTMLElement
    private rim: HTMLElement
    private rimLight: HTMLElement
    private shade: HTMLElement
    private lifted: HTMLElement[]
    private loop = createSpringLoop(ARRIVAL, (values, velocities) => this.paint(values, velocities))
    private goal: Lean = REST
    private device: Lean = REST
    private level: Level | null = null
    private lift = 0
    private held = false
    /** Until the loop first rests; the phone's tilt waits for the turn to finish. */
    private turning = true
    private timer = 0
    private listening = new AbortController()

    /** The wrap holds the card, the light on its edge, its shade and its three text layers. */
    constructor(wrap: HTMLElement) {
        this.wrap = wrap
        this.card = wrap.querySelector<HTMLElement>(".poster") as HTMLElement
        this.rim = wrap.querySelector<HTMLElement>(".rim") as HTMLElement
        this.rimLight = wrap.querySelector<HTMLElement>(".rim-light") as HTMLElement
        this.shade = wrap.querySelector<HTMLElement>(".poster-shade") as HTMLElement
        this.lifted = [...wrap.querySelectorAll<HTMLElement>(".poster-head, .poster-hero, .poster-tiles")]
    }

    /** Runs once; a card that is shown again gets a new CardTilt. */
    start() {
        this.lift = this.card.offsetWidth * LIFT_PER_WIDTH
        this.loop.jump([TURNED.x, TURNED.y])
        this.paint([TURNED.x, TURNED.y], [0, 0])
        this.timer = window.setTimeout(() => { if (!this.held) this.aim(REST, TURN) }, TURN_DELAY_MS)
        this.listen()
    }

    stop() {
        clearTimeout(this.timer)
        this.loop.stop()
        this.rim.classList.remove("lit")
        this.listening.abort()
    }

    /** The phone's tilt is read only on a touch screen. */
    private listen() {
        const options = { signal: this.listening.signal }
        this.wrap.addEventListener("pointerdown", this.lean, options)
        this.wrap.addEventListener("pointermove", this.lean, options)
        this.wrap.addEventListener("pointerleave", this.release, options)
        this.wrap.addEventListener("pointercancel", this.release, options)
        if (window.matchMedia("(pointer: coarse)").matches) this.watchDevice(options.signal)
    }

    /** The iOS app reads the tilt natively: there the page's own events wait for a tap. */
    private watchDevice(signal: AbortSignal) {
        if (import.meta.env.VITE_NATIVE && nativePlatform() === "ios") {
            import("../../../../native/motion").then(({ watchTilt }) => {
                if (!signal.aborted) signal.addEventListener("abort", watchTilt(this.tilt))
            })
        } else {
            window.addEventListener("deviceorientation", this.tilt, { signal })
        }
    }

    private aim(goal: Lean, spring: Spring) {
        this.goal = goal
        this.loop.aim([goal.x, goal.y], spring)
    }

    /** The edge is lit while the card moves; finale.css fades it once the card is still. */
    private paint([x, y]: number[], velocity: number[]) {
        // The loop's resting frame paints the goal itself.
        if (x === this.goal.x && y === this.goal.y) this.turning = false
        const layers = layerTransforms(x, y, this.lift)
        this.card.style.transform = layers.card
        this.rimLight.style.transform = layers.rim
        this.shade.style.transform = layers.shade
        for (const layer of this.lifted) layer.style.transform = layers.text
        this.rim.classList.toggle("lit", Math.hypot(...velocity) > MOVING_SPEED)
    }

    private lean = (event: PointerEvent) => {
        const box = this.wrap.getBoundingClientRect()
        this.held = true
        this.turning = false
        this.aim(pointerLean((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height), FOLLOW)
    }

    private release = () => {
        this.held = false
        this.aim(this.device, SETTLE)
    }

    private tilt = ({ beta, gamma }: Reading) => {
        if (beta === null || gamma === null) return
        const [roll, pitch] = screenTilt(beta, gamma, screen.orientation?.angle ?? 0)
        const lean = deviceLean(this.level, roll, pitch, performance.now())
        this.level = lean.level
        this.device = { x: lean.x, y: lean.y }
        const moved = Math.abs(lean.x - this.goal.x) + Math.abs(lean.y - this.goal.y) > DEVICE_STEP
        if (!this.held && !this.turning && moved) this.aim(this.device, FOLLOW)
    }
}
