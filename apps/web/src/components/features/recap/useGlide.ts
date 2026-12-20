import { useLayoutEffect, useRef, type RefObject } from "react"

type Glider = RefObject<HTMLElement | null>

/**
 * Moves elements smoothly to where a layout change put them, instead of letting them jump.
 * Call the returned function just before the change; `changed` is the state that causes it.
 */
export function useGlide(first: Glider, second: Glider, changed: unknown): () => void {
    const tops = useRef<number[]>([])
    useLayoutEffect(() => {
        const before = tops.current
        tops.current = []
        if (!before.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
        ;[first, second].forEach((glider, index) => glide(glider.current, before[index]))
    }, [first, second, changed])
    return () => { tops.current = [first, second].map((glider) => glider.current?.getBoundingClientRect().top ?? 0) }
}

/** Starts the element at its old place and lets it settle, with the recap's soft spring. */
function glide(element: HTMLElement | null, oldTop: number) {
    if (!element) return
    const moved = oldTop - element.getBoundingClientRect().top
    if (!moved) return
    const style = getComputedStyle(element)
    const timing = { duration: parseFloat(style.getPropertyValue("--spring-soft-t")), easing: style.getPropertyValue("--spring-soft").trim() }
    element.animate([{ transform: `translate3d(0, ${moved}px, 0)` }, { transform: "none" }], timing)
}
