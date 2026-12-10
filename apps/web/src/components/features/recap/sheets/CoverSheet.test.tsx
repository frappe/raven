import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { RecapData } from "../types"
import { CoverSheet } from "./CoverSheet"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const recap: RecapData = { available: true, year: 2026, qualifies: true, total_messages: 1200, threads: [] }

describe("CoverSheet", () => {
    it("shows the counting state without a recap", () => {
        const html = renderToStaticMarkup(<CoverSheet frame="phone" live />)
        expect(html).toContain('<div class="copy" data-state="counting">')
        expect(html).toContain('<span class="wait">Counting your year…</span>')
    })

    it("swaps to the real note once the recap is ready", () => {
        const html = renderToStaticMarkup(<CoverSheet recap={recap} frame="phone" live />)
        expect(html).toContain('<div class="copy" data-state="ready">')
        expect(html).toContain('<span class="wait" aria-hidden="true">Counting your year…</span>')
        expect(html).toContain('<span class="ready">2026 in messages, people and channels. It takes about a minute.</span>')
    })
})
