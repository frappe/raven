import { useRef, type MouseEvent, type PointerEvent } from "react"
import { hapticTick } from "@utils/haptics"

// The gesture of swipe-to-read on notification rows: same slop, flick and edge guard.
/** The screen edges belong to the iOS back-swipe. */
const EDGE_GUARD_PX = 32
const COMMIT_PX = 56
const SLOP_PX = 12
/** px/ms, in the direction the row has moved. */
const FLICK_VELOCITY = 0.5
const FLICK_MIN_PX = 20
/** The click synthesized from the drag would activate the row. */
const CLICK_GUARD_MS = 300

type Swipe = { pointerId: number; startX: number; startY: number; active: boolean; velocity: number; lastX: number; lastTime: number }

/** What a touch that has moved (`along` the line either way, `across` it) is doing: swiping the row, scrolling, or undecided. */
export function swipeIntent(along: number, across: number): "swipe" | "scroll" | undefined {
    if (Math.abs(across) > SLOP_PX && Math.abs(across) > Math.abs(along)) return "scroll"
    if (Math.abs(along) > SLOP_PX && Math.abs(along) > Math.abs(across)) return "swipe"
}

/** A release carries the row away past the commit distance either way, or on a flick in the direction it has moved. */
export function swipesAway(along: number, velocity: number): boolean {
    const distance = Math.abs(along)
    return distance >= COMMIT_PX || (velocity * Math.sign(along) > FLICK_VELOCITY && distance >= FLICK_MIN_PX)
}

function snapBack(row: HTMLElement) {
    row.style.transition = "transform 150ms ease-out"
    row.style.transform = ""
    window.setTimeout(() => { row.style.transition = "" }, 200)
}

function throwAway(row: HTMLElement, sign: number) {
    row.style.transition = "transform 200ms ease-out, opacity 200ms ease-out"
    row.style.transform = `translateX(${((row.parentElement?.clientWidth ?? 400) + 32) * sign}px)`
    row.style.opacity = "0"
}

/**
 * A touch swipe to either side carries a row off the screen; `onSwipedAway` runs as it leaves.
 * Spread `handlers` on the row's wrapper, which needs `touch-action: pan-y`, and give `rowRef` to the element that moves.
 */
export function useSwipeAway(onSwipedAway: () => void) {
    const rowRef = useRef<HTMLDivElement>(null)
    const swipeRef = useRef<Swipe | null>(null)
    const suppressClickUntil = useRef(0)

    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType !== "touch") return
        if (event.clientX <= EDGE_GUARD_PX || event.clientX >= window.innerWidth - EDGE_GUARD_PX) return
        const { pointerId, clientX, clientY, timeStamp } = event
        swipeRef.current = { pointerId, startX: clientX, startY: clientY, active: false, velocity: 0, lastX: clientX, lastTime: timeStamp }
    }

    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        const swipe = swipeRef.current
        const row = rowRef.current
        if (!swipe || !row || swipe.pointerId !== event.pointerId) return
        const along = event.clientX - swipe.startX
        if (!swipe.active) {
            const intent = swipeIntent(along, event.clientY - swipe.startY)
            if (intent === "scroll") swipeRef.current = null
            if (intent !== "swipe") return
            swipe.active = true
            event.currentTarget.setPointerCapture(event.pointerId)
            row.style.transition = "none"
        }
        const elapsed = event.timeStamp - swipe.lastTime
        if (elapsed > 0) swipe.velocity = (event.clientX - swipe.lastX) / elapsed
        swipe.lastX = event.clientX
        swipe.lastTime = event.timeStamp
        row.style.transform = `translateX(${along}px)`
    }

    const onPointerEnd = (event: PointerEvent) => {
        const swipe = swipeRef.current
        const row = rowRef.current
        if (!swipe || swipe.pointerId !== event.pointerId) return
        swipeRef.current = null
        if (!swipe.active || !row) return
        suppressClickUntil.current = performance.now() + CLICK_GUARD_MS
        const along = event.clientX - swipe.startX
        if (event.type === "pointercancel" || !swipesAway(along, swipe.velocity)) return snapBack(row)
        throwAway(row, Math.sign(along))
        hapticTick()
        onSwipedAway()
    }

    const onClickCapture = (event: MouseEvent) => {
        if (performance.now() > suppressClickUntil.current) return
        suppressClickUntil.current = 0
        event.preventDefault()
        event.stopPropagation()
    }

    return { rowRef, handlers: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onClickCapture } }
}
