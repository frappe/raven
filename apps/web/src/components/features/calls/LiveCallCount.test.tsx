import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { LiveCallCountView } from "./LiveCallCount"

beforeEach(() => vi.stubGlobal("window", {}))
afterEach(() => vi.unstubAllGlobals())

it("says what the number means", () => {
    const out = renderToStaticMarkup(<LiveCallCountView people={3} />)
    expect(out).toContain('aria-label="3 in the call"')
    expect(out).toContain(">3<")
})
