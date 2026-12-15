import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import _ from "@lib/translate"
import { numeralEms } from "./format"
import type { RecapData, RecapThread } from "./types"
import { QuietSheet } from "./sheets/QuietSheet"
import { Statement } from "./sheets/Statement"
import { ThreadsSheet } from "./sheets/ThreadsSheet"
import { TotalSheet } from "./sheets/TotalSheet"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const base: RecapData = { available: true, year: 2026, qualifies: true, total_messages: 45118, threads: [] }
const thread = (replies: number): RecapThread => ({ thread: "t1", title: "Release checklist", channel_name: "dev", replies, participants: [] })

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

describe("Statement", () => {
    const sentence = "You shared {0} images in #{1}."
    const statement = () => renderToStaticMarkup(<Statement sentence={_(sentence)} figure={<b>7</b>} inline={[<i>dev</i>]} tailDelay="560ms" />)

    it("leads in with the words before the figure and closes with the words after", () => {
        expect(statement()).toBe('<p class="lead" data-in="blur">You shared</p><b>7</b><p class="title sm" data-in="blur" style="--d:560ms">images in #<i>dev</i>.</p>')
    })

    it("follows a translation that puts the figure first or last", () => {
        ;(globalThis as any).window = { frappe: { _messages: { [sentence]: "{0} Bilder in #{1} geteilt." } } }
        expect(statement()).toBe('<b>7</b><p class="title sm" data-in="blur" style="--d:560ms">Bilder in #<i>dev</i> geteilt.</p>')
        ;(globalThis as any).window = { frappe: { _messages: { [sentence]: "In #{1} geteilte Bilder: {0}" } } }
        expect(statement()).toBe('<p class="lead" data-in="blur">In #<i>dev</i> geteilte Bilder:</p><b>7</b>')
    })
})
