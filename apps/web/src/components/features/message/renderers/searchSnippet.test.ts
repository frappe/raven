import { describe, expect, it } from "vitest"
import type { Message } from "@raven/types/common/Message"
import type { SearchResult } from "@hooks/useSqliteSearch"
import { searchResultToMessage } from "@components/common/MessageResultBlock/searchResultToMessage"
import { compactSnippet, isSearchSnippet } from "./searchSnippet"

const row = (overrides: Partial<SearchResult>): SearchResult => ({
    name: "m1",
    id: "Raven Message:m1",
    title: "",
    content: "",
    author: "a@example.com",
    channel_id: "general",
    creation: "2026-11-30 10:00:00.000000",
    ...overrides,
})

describe("searchResultToMessage", () => {
    it("marks every message type it builds as a search snippet", () => {
        for (const message_type of ["Text", "Poll", "File", "Image"]) {
            const message = searchResultToMessage(row({ message_type, content: "<img src=x>" }))
            expect(isSearchSnippet(message)).toBe(true)
        }
    })

    it("leaves other messages unmarked", () => {
        expect(isSearchSnippet({ name: "m2", text: "<p>hi</p>" } as Message)).toBe(false)
    })
})

describe("compactSnippet", () => {
    it("drops indentation and blank lines, keeping single line breaks", () => {
        const code = "...frappe.throw(_(\"no\"))\n    if <mark>not</mark> ok:\n\n\n        raise it\n  \ndef next():"
        expect(compactSnippet(code)).toBe("...frappe.throw(_(\"no\"))\nif <mark>not</mark> ok:\nraise it\ndef next():")
    })

    it("starts one line before the first match, so a clamp can't hide it", () => {
        const trace = "Traceback (most recent call last):\n  File a.py\n  File b.py\n  File c.py\n    raise frappe.ValidationError\n<mark>frappe.throw</mark> failed\nafter"
        expect(compactSnippet(trace)).toBe("...raise frappe.ValidationError\n<mark>frappe.throw</mark> failed\nafter")
    })

    it("trims a long lead-in on the match's line", () => {
        const prose = "we spent the whole afternoon going over every single option before settling on the <mark>permission</mark> model"
        expect(compactSnippet(prose)).toBe("...single option before settling on the <mark>permission</mark> model")
    })

    it("never cuts the match out when its lead-in has no space, like a path", () => {
        const path = 'File "/Users/x/Developer/frappe/apps/frappe/frappe/model/<mark>document</mark>.py", line 553, in _save'
        expect(compactSnippet(path)).toContain("<mark>document</mark>.py")
        expect(compactSnippet("x".repeat(60) + "<mark>foo</mark> bar")).toBe("..." + "x".repeat(40) + "<mark>foo</mark> bar")
    })

    it("keeps only the tail of a long line before the match", () => {
        const out = compactSnippet("word ".repeat(120).trim() + "\n<mark>hit</mark> here")
        const [context, match] = out.split("\n")
        expect(context.startsWith("...")).toBe(true)
        expect(context.length).toBeLessThanOrEqual(84)
        expect(match).toBe("<mark>hit</mark> here")
    })

    it("keeps a snippet whose match is near the start as it is", () => {
        expect(compactSnippet("Hi\n<mark>deploy</mark> now")).toBe("Hi\n<mark>deploy</mark> now")
    })

    it("collapses runs of spaces inside a line", () => {
        expect(compactSnippet("Soham   58966\tDocument")).toBe("Soham 58966 Document")
    })
})
