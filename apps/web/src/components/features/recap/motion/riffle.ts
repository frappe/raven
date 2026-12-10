const LIFT: Keyframe[] = [
    { translate: "0 0", offset: 0, easing: "ease-in-out" },
    { translate: "0 -6%", offset: 0.2, easing: "ease-in-out" },
    { translate: "0 0", offset: 0.45 },
    { translate: "0 0", offset: 1 },
]
const PASS_MS = 1800
/** The fan has settled by then. */
const DELAY_MS = 1500
const STAGGER_MS = 90

/** Lifts each card in turn on a loop, unless motion is reduced; the returned function lets a lift under way finish its pass. */
export function riffle(cards: HTMLElement[]): () => void {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
    const animations = cards.map((card, position) => card.animate(LIFT, {
        duration: PASS_MS, delay: DELAY_MS + position * STAGGER_MS, iterations: Infinity,
    }))
    return () => animations.forEach(finishPass)
}

/** A card still in its delay stops at once; a lifting one ends with the pass it is in. */
function finishPass(animation: Animation) {
    const currentIteration = animation.effect?.getComputedTiming().currentIteration
    if (currentIteration == null) return animation.cancel()
    animation.effect?.updateTiming({ iterations: currentIteration + 1 })
}
