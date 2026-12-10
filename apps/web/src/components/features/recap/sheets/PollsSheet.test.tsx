import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { RecapData, RecapPolls } from "../types"
import { PollsSheet } from "./PollsSheet"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

function render(polls: RecapPolls): string {
    const recap: RecapData = { available: true, year: 2026, qualifies: true, total_messages: 10, threads: [], polls }
    return renderToStaticMarkup(<PollsSheet recap={recap} frame="phone" live={false} />)
}

describe("PollsSheet", () => {
    it("says the viewer reads the room when most decided polls went their way", () => {
        const html = render({ voted: 46, with_majority: 41, against_majority: 3 })
        expect(html).toContain("<strong>41</strong> of them went the way you voted. You read the room.")
    })

    it("says the viewer votes their own way when few decided polls went their way", () => {
        const html = render({ voted: 10, with_majority: 2, against_majority: 8 })
        expect(html).toContain("<strong>2</strong> of them went the way you voted. You vote your own way.")
    })

    it("adds no aside for a middling rate", () => {
        expect(render({ voted: 10, with_majority: 5, against_majority: 5 })).toContain("<strong>5</strong> of them went the way you voted.</p>")
    })

    it("adds no aside under five decided polls", () => {
        expect(render({ voted: 6, with_majority: 4, against_majority: 0 })).toContain("<strong>4</strong> of them went the way you voted.</p>")
    })

    it("words the note for a single poll", () => {
        expect(render({ voted: 1, with_majority: 1, against_majority: 0 })).toContain("It went the way you voted.</p>")
        expect(render({ voted: 1, with_majority: 0, against_majority: 1 })).toContain("It went the other way.</p>")
    })

    it("leaves out the note when no poll was decided", () => {
        expect(render({ voted: 4, with_majority: 0, against_majority: 0 })).not.toContain('class="note"')
    })

    it("leaves out the No majority row when every poll was decided", () => {
        const html = render({ voted: 10, with_majority: 7, against_majority: 3 })
        expect(html.match(/role="listitem"/g)).toHaveLength(2)
        expect(html).not.toContain("No majority")
    })

    it("shows the No majority row with the remaining votes", () => {
        expect(render({ voted: 46, with_majority: 41, against_majority: 3 })).toMatch(/<span>No majority<\/span><b>2<\/b>/)
    })
})
