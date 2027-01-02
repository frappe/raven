import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@components/ui/tooltip"
import { CallButtonView } from "./CallButtonView"

const render = (people: number) =>
    renderToStaticMarkup(
        <TooltipProvider>
            <CallButtonView people={people} large={false} onJoin={() => {}} />
        </TooltipProvider>,
    )

describe("CallButtonView", () => {
    beforeEach(() => vi.stubGlobal("window", {}))
    afterEach(() => vi.unstubAllGlobals())

    it("offers to start a call when nobody is in one", () => {
        expect(render(0)).toContain('aria-label="Start a call"')
    })

    it("shows who is in and offers to join a live call", () => {
        const out = render(3)
        expect(out).toContain("3 in the call")
        expect(out).toContain('aria-label="Join the call"')
    })
})
