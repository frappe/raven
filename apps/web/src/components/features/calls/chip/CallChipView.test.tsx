import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { CallState } from "@stores/calls/callState"
import { testCall, testPerson } from "../testCall"

vi.mock("@components/features/message/UserAvatar", () => ({ UserAvatar: () => null }))

const { CallChipView } = await import("./CallChipView")
const { ChipOpener } = await import("./ChipOpener")

const PEOPLE = [testPerson("Robin", { isYou: true }), testPerson("Sam", { speaking: true }), testPerson("Priya", { microphone: "muted" })]

const render = ({ people = PEOPLE, state = {} as Partial<CallState>, showChannel = false, large = false } = {}) =>
    renderToStaticMarkup(
        <CallChipView call={testCall(people, state)} showChannel={showChannel} large={large} opener={<ChipOpener />} />,
    )

describe("CallChipView", () => {
    beforeEach(() => vi.stubGlobal("window", {}))
    afterEach(() => vi.unstubAllGlobals())

    it("shows who is in, the time and the controls", () => {
        const out = render()
        for (const label of ["People in the call", "Robin", "Sam, speaking", "Priya, muted", "Open the call panel", "Mute microphone", "Leave the call"]) {
            expect(out).toContain(`aria-label="${label}"`)
        }
        expect(out).toContain("1:05")
        expect(out).not.toContain("+1")
        expect(out).not.toContain("design")
    })

    it("shows three faces and counts the rest", () => {
        const out = render({ people: ["a", "b", "c", "d", "e"].map((name) => testPerson(name)) })
        expect(out.match(/data-speaking/g)).toHaveLength(3)
        expect(out).toContain("+2")
    })

    it("names the call's channel elsewhere", () => {
        expect(render({ showChannel: true })).toContain("design")
    })

    it("leaves the leave button to the sheet on mobile", () => {
        expect(render({ large: true })).not.toContain("Leave the call")
    })

    it("says so while joining, with leaving as the only control", () => {
        const out = render({ people: [], state: { phase: "joining", muted: true } })
        expect(out).toContain("Joining…")
        expect(out).toMatch(/disabled=""[^>]*aria-label="Unmute microphone"|aria-label="Unmute microphone"[^>]*disabled=""/)
        expect(out).toContain("Leave the call")
    })

    it("offers to enable sound the browser blocked", () => {
        expect(render()).not.toContain("Enable sound")
        expect(render({ state: { soundBlocked: true } })).toContain('aria-label="Enable sound"')
    })
})
