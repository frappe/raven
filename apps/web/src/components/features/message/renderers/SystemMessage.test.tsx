import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@components/ui/tooltip"

vi.mock("@hooks/useMessageRowLookups", () => ({ useUsersById: () => new Map() }))
vi.mock("@hooks/use-mobile", () => ({ useIsMobile: () => false }))
vi.mock("@components/features/message/UserAvatar", () => ({ UserAvatar: () => null }))
vi.mock("@utils/preferences", async () => ({ timeFormatAtom: (await import("jotai")).atom("24-hour") }))

const { default: SystemMessage } = await import("./SystemMessage")

const render = (data: object) =>
    renderToStaticMarkup(
        <TooltipProvider>
            <SystemMessage message="Server text" time="2027-01-01 10:00:00" data={JSON.stringify(data)} />
        </TooltipProvider>,
    )

describe("SystemMessage for an ended call", () => {
    beforeEach(() => vi.stubGlobal("window", {}))
    afterEach(() => vi.unstubAllGlobals())

    it("shows how long it ran and how many people joined", () => {
        const out = render({ event: "call_ended", call: "c", duration: 725, participants: ["a", "b", "c", "d"] })
        expect(out).toContain("Call ended, 12 min, 4 people.")
    })

    it("falls back to the server's text without participants", () => {
        expect(render({ event: "call_ended", call: "c", duration: 5 })).toContain("Server text")
    })
})
