import type { Message } from "@raven/types/common/Message"

/** A message built from a search row: its text is an FTS snippet, plain text with `<mark>` spans. */
export type SearchSnippetMessage = Message & { _searchSnippet: true }

export const isSearchSnippet = (message: Message): boolean =>
    (message as SearchSnippetMessage)._searchSnippet === true
