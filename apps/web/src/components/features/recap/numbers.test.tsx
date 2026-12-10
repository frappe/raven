import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { numeralEms } from "./format"
import type { RecapData, RecapThread } from "./types"
import { QuietSheet } from "./sheets/QuietSheet"
import { ThreadsSheet } from "./sheets/ThreadsSheet"
import { TotalSheet } from "./sheets/TotalSheet"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const base: RecapData = { available: true, year: 2026, qualifies: true, total_messages: 45118, threads: [] }
const thread = (replies: number): RecapThread => ({ thread: "t1", title: "Release checklist", channel_name: "dev", workspace: "Engineering", replies, participants: [] })

describe("numeralEms", () => {
    it("grows with every digit and separator", () => {
        expect(numeralEms(7)).toBeLessThan(numeralEms(77))
        expect(numeralEms(999)).toBeLessThan(numeralEms(1000))
    })
})

describe("TotalSheet share line", () => {
    const note = (your_messages: number) => renderToStaticMarkup(<TotalSheet recap={{ ...base, your_messages }} frame="phone" live={false} />)

    it("calls a small count brief", () => {
        expect(note(1)).toContain("of them was yours. Short and to the point.")
        expect(note(99)).toContain("of them were yours. Short and to the point.")
    })

    it("makes no remark on a larger count past one in twelve", () => {
        expect(note(100)).toContain("<strong>100</strong> of them were yours.</p>")
        expect(note(2888)).toContain("of them were yours.</p>")
    })
})

describe("QuietSheet", () => {
    const lead = (total_messages: number) => renderToStaticMarkup(<QuietSheet recap={{ ...base, qualifies: false, total_messages }} frame="phone" live={false} />)

    it("counts one message in the singular", () => {
        expect(lead(1)).toContain("1 message so far")
        expect(lead(0)).toContain("0 messages so far")
    })
})

describe("ThreadsSheet", () => {
    const sheet = (replies: number) => renderToStaticMarkup(<ThreadsSheet recap={{ ...base, threads: [thread(replies)] }} frame="phone" live={false} />)

    it("remarks on the thread only when it ran long", () => {
        expect(sheet(9)).not.toContain("keep going")
        expect(sheet(10)).toContain("Some conversations just keep going.")
    })
})
