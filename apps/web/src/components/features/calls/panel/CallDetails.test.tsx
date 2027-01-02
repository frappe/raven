import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import type { CallPerson } from "@stores/calls/callPeople"
import type { CallState } from "@stores/calls/callState"
import { testCall, testPerson } from "../testCall"

vi.mock("@components/features/message/UserAvatar", () => ({ UserAvatar: () => null }))

const { CallDetails } = await import("./CallDetails")

const render = (people: CallPerson[], state: Partial<CallState> = {}) =>
    renderToStaticMarkup(
        <MemoryRouter>
            <CallDetails call={testCall(people, state)} action={<button aria-label="Collapse the call panel" />} />
        </MemoryRouter>,
    )

describe("CallDetails", () => {
    beforeEach(() => vi.stubGlobal("window", {}))
    afterEach(() => vi.unstubAllGlobals())

    it("links to the channel and has every control", () => {
        const out = render([])
        expect(out).toContain('href="/team/design"')
        for (const label of ["Go to design", "Collapse the call panel", "People in the call", "Mute microphone", "Choose microphone", "Leave the call"]) {
            expect(out).toContain(`aria-label="${label}"`)
        }
        expect(out).toContain("1:05")
    })

    it("has a row per person: you, who speaks and who is muted", () => {
        const out = render([testPerson("Robin", { isYou: true }), testPerson("Sam", { speaking: true }), testPerson("Priya", { microphone: "muted" })])
        expect(out).toContain(">you<")
        expect(out).toContain('aria-label="Sam, speaking"')
        expect(out).toContain('aria-label="Priya, muted"')
        expect(out.match(/lucide-mic-off/g)).toHaveLength(1)
        expect(out.match(/animate-speaking-bar/g)).toHaveLength(5)
    })

    it("waits a moment before showing someone who sends no microphone yet as muted", () => {
        expect(render([testPerson("Zoe", { microphone: "none" })])).toContain("delay-2000")
        expect(render([testPerson("Zoe", { microphone: "muted" })])).not.toContain("delay-2000")
    })

    it("replaces the time while reconnecting", () => {
        const out = render([], { reconnecting: true })
        expect(out).toContain("Reconnecting…")
        expect(out).not.toContain("1:05")
    })

    it("offers to enable sound the browser blocked", () => {
        expect(render([], { soundBlocked: true })).toContain("Enable sound")
    })
})
