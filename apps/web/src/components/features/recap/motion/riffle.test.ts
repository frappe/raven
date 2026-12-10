import { afterEach, describe, expect, it, vi } from "vitest"
import { riffle } from "./riffle"

type StubAnimation = { cancel: ReturnType<typeof vi.fn>; effect: { getComputedTiming: () => { currentIteration: number | null }; updateTiming: ReturnType<typeof vi.fn> } }

function stubWindow(reducedMotion: boolean) {
    ;(globalThis as any).window = { matchMedia: () => ({ matches: reducedMotion }) }
}

function fakeCard(currentIteration: number | null) {
    const animation: StubAnimation = { cancel: vi.fn(), effect: { getComputedTiming: () => ({ currentIteration }), updateTiming: vi.fn() } }
    const card = { animate: vi.fn<(keyframes: Keyframe[], options: KeyframeAnimationOptions) => StubAnimation>(() => animation) }
    return { card, animation, element: card as unknown as HTMLElement }
}

afterEach(() => { delete (globalThis as any).window })

describe("riffle", () => {
    it("starts one looping lift per card with staggered delays", () => {
        stubWindow(false)
        const cards = [fakeCard(null), fakeCard(null)]
        riffle(cards.map(({ element }) => element))
        expect(cards[0].card.animate.mock.calls[0][1]).toEqual({ duration: 1800, delay: 1500, iterations: Infinity })
        expect(cards[1].card.animate.mock.calls[0][1]).toMatchObject({ delay: 1590 })
    })
    it("cancels a card still in its delay", () => {
        stubWindow(false)
        const waiting = fakeCard(null)
        riffle([waiting.element])()
        expect(waiting.animation.cancel).toHaveBeenCalled()
        expect(waiting.animation.effect.updateTiming).not.toHaveBeenCalled()
    })
    it("lets a lifting card finish its pass", () => {
        stubWindow(false)
        const lifting = fakeCard(3)
        riffle([lifting.element])()
        expect(lifting.animation.effect.updateTiming).toHaveBeenCalledWith({ iterations: 4 })
        expect(lifting.animation.cancel).not.toHaveBeenCalled()
    })
    it("starts nothing when motion is reduced", () => {
        stubWindow(true)
        const card = fakeCard(null)
        riffle([card.element])()
        expect(card.card.animate).not.toHaveBeenCalled()
    })
})
