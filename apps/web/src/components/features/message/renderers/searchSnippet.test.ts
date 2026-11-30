import { describe, expect, it } from "vitest"
import type { Message } from "@raven/types/common/Message"
import type { SearchResult } from "@hooks/useSqliteSearch"
import { searchResultToMessage } from "@components/common/MessageResultBlock/searchResultToMessage"
import { isSearchSnippet } from "./searchSnippet"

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
