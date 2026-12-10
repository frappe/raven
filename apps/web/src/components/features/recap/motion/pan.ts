/** Names that may pan; each holds its text in one inner `.pan` span. */
const NAME_BOXES = ".row .name, .t-channel"
/** The rows' entrances have settled by then. */
export const PAN_DELAY_MS = 1600
const PIXELS_PER_SECOND = 60
const TRAVEL_MIN_MS = 500
const TRAVEL_MAX_MS = 1600
const HOLD_MS = 700
const RETURN_MS = 450
const RETURN_EASING = "cubic-bezier(0.77, 0, 0.175, 1)"

type PanTimings = { distance: number; travel: number; duration: number }
type PanTarget = { box: HTMLElement; text: HTMLElement; timings: PanTimings }

/** Slides toward the text's start: right in a right-to-left box, left otherwise. */
export function panTimings(overflow: number, rtl: boolean): PanTimings {
    const travel = Math.min(TRAVEL_MAX_MS, Math.max(TRAVEL_MIN_MS, (overflow / PIXELS_PER_SECOND) * 1000))
    return { distance: rtl ? overflow : -overflow, travel, duration: travel + HOLD_MS + RETURN_MS }
}

/** Pans every cut-off name under `root` once, after the delay; the returned function cancels it. */
export function panNames(root: HTMLElement): () => void {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
    const animations: Animation[] = []
    const timer = window.setTimeout(() => animations.push(...measure(root).map(play)), PAN_DELAY_MS)
    return () => {
        window.clearTimeout(timer)
        animations.forEach((animation) => animation.cancel())
    }
}

/** Reads every box before any is written. */
function measure(root: HTMLElement): PanTarget[] {
    return [...root.querySelectorAll<HTMLElement>(NAME_BOXES)].flatMap((box) => {
        const text = box.querySelector<HTMLElement>(":scope > .pan")
        const overflow = box.scrollWidth - box.clientWidth
        if (!text || overflow <= 0) return []
        return [{ box, text, timings: panTimings(overflow, getComputedStyle(box).direction === "rtl") }]
    })
}

function play({ box, text, timings }: PanTarget): Animation {
    const { distance, travel, duration } = timings
    const end = `${distance}px 0`
    box.dataset.pan = ""
    const animation = text.animate([
        { translate: "0 0", offset: 0, easing: "ease-in-out" },
        { translate: end, offset: travel / duration },
        { translate: end, offset: (travel + HOLD_MS) / duration, easing: RETURN_EASING },
        { translate: "0 0", offset: 1 },
    ], duration)
    const rest = () => delete box.dataset.pan
    animation.onfinish = rest
    animation.oncancel = rest
    return animation
}
