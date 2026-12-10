import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { RecapData, RecapMostReacted, RecapReaction } from "../types"
import { ReactedSheet } from "./ReactedSheet"

vi.mock("@raven/lib/hooks/useCurrentRavenUser", () => ({
    default: () => ({ myProfile: { name: "meera@example.com", full_name: "Meera", type: "User", enabled: 1 } }),
}))

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const mostReacted: RecapMostReacted = {
    message: "m1",
    text: "v3 is live.",
    file: null,
    channel_name: "announcements",
    in_direct_message: false,
    count: 4,
    reactions: [{ emoji: "🎉", is_custom: 0, count: 3 }, { emoji: "/files/parrot.gif", is_custom: 1, count: 1 }],
}

function render(most_reacted: RecapMostReacted): string {
    const recap: RecapData = { available: true, year: 2026, qualifies: true, total_messages: 10, threads: [], most_reacted }
    return renderToStaticMarkup(<ReactedSheet recap={recap} frame="phone" live={false} />)
}

describe("ReactedSheet", () => {
    it("draws a custom reaction's badge as an image", () => {
        expect(render(mostReacted)).toMatch(/<span class="badge"[^>]*>(?:(?!<\/span><b).)*<img[^>]*src="\/files\/parrot.gif"/)
    })

    it("clamps the message text", () => {
        expect(render(mostReacted)).toContain('<p class="m-text" dir="ltr"><bdi>v3 is live.</bdi></p>')
    })

    it("shows a backtick-wrapped word as code", () => {
        expect(render({ ...mostReacted, text: "ship `v3` today" })).toMatch(/<p class="m-text"[^>]*>.*<code[^>]*>v3<\/code>/)
    })

    it("shows the message's picture inside the card", () => {
        expect(render({ ...mostReacted, file: "/files/sunset.png" })).toMatch(/<div class="card message"(?:(?!<div class="badges").)*<div class="shot"[^>]*>(?:(?!<\/div>).)*<img[^>]*src="\/files\/sunset.png"/)
    })

    it("leaves out the card when the message has no text and no picture", () => {
        expect(render({ ...mostReacted, text: "" })).not.toContain('class="card message"')
    })

    it("uses the singular for one reaction", () => {
        const one = render({ ...mostReacted, count: 1, reactions: [{ emoji: "🎉", is_custom: 0, count: 1 }] })
        expect(one).toContain('reaction in #<span dir="auto">announcements</span>.')
    })

    it("gathers the reactions past the seventh into one more badge", () => {
        const reactions: RecapReaction[] = [
            ...["🎉", "👍", "😀", "🔥", "❤️", "👀", "🚀"].map((emoji): RecapReaction => ({ emoji, is_custom: 0, count: 3 })),
            { emoji: "🙌", is_custom: 0, count: 2 },
            { emoji: "/files/parrot.gif", is_custom: 1, count: 1 },
        ]
        const html = render({ ...mostReacted, count: 24, reactions })
        expect(html.match(/<span class="badge"/g)).toHaveLength(7)
        expect(html).toMatch(/<span class="badge more" role="img" aria-label="3 more reactions"[^>]*>\+<b data-count="true" style="min-width:1ch">3<\/b><\/span>/)
    })

    it("gives each of eight reactions its own badge", () => {
        const reactions = ["🎉", "👍", "😀", "🔥", "❤️", "👀", "🚀", "🙌"].map((emoji): RecapReaction => ({ emoji, is_custom: 0, count: 1 }))
        const html = render({ ...mostReacted, count: 8, reactions })
        expect(html.match(/<span class="badge"/g)).toHaveLength(8)
        expect(html).not.toContain("badge more")
    })

    it("names the channel, or a direct message in its place", () => {
        expect(render(mostReacted)).toContain('reactions in #<span dir="auto">announcements</span>.')
        expect(render({ ...mostReacted, channel_name: null, in_direct_message: true })).toContain("reactions in a direct message.")
    })
})
