import { expandFileTypeGroups } from "@components/common/filters/fileTypeOptions"
import { SearchFilters } from "@components/features/search/types";
import { useCursorPages } from "@hooks/useCursorPages"

export type SearchResult = {
    name: string;
    id: string;
    title: string;
    content: string;
    author: string;
    channel_id: string;
    creation: string;
    parent_channel_id?: string;
    mentions?: string;
    is_thread?: 1 | 0;
    message_type?: string;
    is_bot_message?: 1 | 0;
    bot?: string;
    poll_id?: string;
    file_type?: string;
    file_size?: number;
    internal_link?: string;
    /** Small stored preview of an image file — render THIS in tiles/rows, not the original. */
    file_thumbnail?: string;
    thumbnail_width?: number;
    thumbnail_height?: number;
    preview_data?: string;
};

type ApiFilters = Record<string, string | number | string[]>

const normalizeFilters = (filters: SearchFilters): ApiFilters => {
    // remove empty values and expand file type groups
    // we will probably not need this when file search removed from sqlite search
    const out: ApiFilters = {}
    for (const [key, value] of Object.entries(filters)) {
        if (key === 'query') continue
        if (value === '' || value === null || value === undefined) continue
        if (Array.isArray(value) && value.length === 0) continue
        if (key === 'file_type' && Array.isArray(value)) {
            out[key] = expandFileTypeGroups(value)
        }
        else {
            out[key] = value as string | number | string[]
        }
    }
    return out
}

/**
 * Messages, files, polls and threads from the sqlite FTS index, newest first,
 * one page at a time: call `loadMore` as the list nears its end.
 *
 * Short queries behave as sqlite FTS defines them — tokens under 4 chars match
 * exactly rather than by prefix.
 *
 * @param query - User search input, used AS GIVEN — no debounce here;
 *                callers own debouncing (see useLinkSearch for the reasoning).
 * @param filters - Server-side filters (channel, author, message_type, etc.).
 */
export const useSqliteSearch = (query?: string, filters?: SearchFilters) => {
    const normalized = filters ? normalizeFilters(filters) : {}
    return useCursorPages<SearchResult>(
        "raven.api.search.sqlite_search",
        {
            query: query ?? "",
            filters: Object.keys(normalized).length ? JSON.stringify(normalized) : undefined,
        },
        "id",
    )
}
