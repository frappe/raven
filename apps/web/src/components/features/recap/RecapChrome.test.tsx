import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { RecapChrome } from "./RecapChrome"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const noop = () => { }

describe("RecapChrome", () => {
    it("labels the sound button by what a press does", () => {
        const off = renderToStaticMarkup(<RecapChrome year={2026} onClose={noop} soundOn={false} onToggleSound={noop} />)
        const on = renderToStaticMarkup(<RecapChrome year={2026} onClose={noop} soundOn onToggleSound={noop} />)
        expect(off).toContain('aria-label="Turn sound on"')
        expect(on).toContain('aria-label="Turn sound off"')
    })
})
