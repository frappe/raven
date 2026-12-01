import type { Message } from "@raven/types/common/Message"

/** A message built from a search row: its text is an FTS snippet, plain text with `<mark>` spans. */
export type SearchSnippetMessage = Message & { _searchSnippet: true }

export const isSearchSnippet = (message: Message): boolean =>
    (message as SearchSnippetMessage)._searchSnippet === true

/** At most this much text before the match on its own line. */
const MAX_LEAD = 40
/** At most this much of the line kept before the match's line, about one row of text. */
const MAX_CONTEXT = 80

const cut = (line: string) => (line.startsWith("...") ? line : `...${line}`)

/** The line from at most `max` characters before `end`, starting on a word when one starts in that range. */
const tail = (line: string, end: number, max: number) => {
    if (end <= max) return line
    const from = end - max
    const space = line.indexOf(" ", from)
    return cut(line.slice(space !== -1 && space < end ? space + 1 : from))
}

/**
 * A snippet for a results list: no indentation, blank lines or runs of spaces; single line breaks stay.
 * It starts one line before the first match, with a short lead-in, so a clamped row still shows the match.
 */
export const compactSnippet = (text: string): string => {
    const lines = text
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
    const hit = lines.findIndex((line) => line.includes("<mark>"))
    if (hit === -1) return lines.join("\n")

    const match = tail(lines[hit], lines[hit].indexOf("<mark>"), MAX_LEAD)
    if (hit === 0) return [match, ...lines.slice(1)].join("\n")
    // One line of context before the match: its end, nearest the match.
    const context = tail(lines[hit - 1], lines[hit - 1].length, MAX_CONTEXT)
    return [hit > 1 ? cut(context) : context, match, ...lines.slice(hit + 1)].join("\n")
}
