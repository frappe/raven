import { FrappeConfig, FrappeContext, useSWRInfinite } from "frappe-react-sdk"
import { useCallback, useContext, useEffect, useMemo } from "react"
import { expandFileTypeGroups } from "@components/common/filters/FileTypeFilter"
import { SearchFilters } from "@components/features/search/types";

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

type SearchPageKey = {
    api: "raven.api.search.sqlite_search"
    query: string
    filters?: string
    limit: number
    cursor_creation?: string
    cursor_id?: string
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
 * @param pageSize - Rows per page. Default 50.
 */
export const useSqliteSearch = (
    query?: string,
    filters?: SearchFilters,
    pageSize: number = 50,
) => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    const searchText = query ?? ''

    // A string, so the page keys stay equal across renders for the same filters.
    const normalized = filters ? normalizeFilters(filters) : {}
    const apiFilters = Object.keys(normalized).length ? JSON.stringify(normalized) : undefined

    const getKey = useCallback(
        (pageIndex: number, previousPage: SearchResult[] | null): SearchPageKey | null => {
            // A short page means the previous fetch drained the set.
            if (previousPage && previousPage.length < pageSize) return null
            const last = previousPage?.[previousPage.length - 1]
            return {
                api: "raven.api.search.sqlite_search",
                query: searchText,
                filters: apiFilters,
                limit: pageSize,
                cursor_creation: last?.creation,
                cursor_id: last?.id,
            }
        },
        [searchText, apiFilters, pageSize],
    )

    const { data, error, isLoading, size, setSize } = useSWRInfinite<SearchResult[]>(
        getKey,
        ({ api, ...params }: SearchPageKey) =>
            call.get<{ message: SearchResult[] }>(api, params).then((res) => res.message),
        {
            revalidateOnFocus: false,
            revalidateIfStale: false,
            // A search shows its cached rows at once, then refetches its first page so new
            // messages appear; callers remount per query (key) for this to run per search.
            revalidateOnMount: true,
            revalidateFirstPage: false,
        },
    )

    // Each page holds only rows older than the previous page's last row, so pages never overlap.
    const results = useMemo(() => data?.flat() ?? [], [data])

    // A requested page that has not landed yet.
    const isLoadingMore = !!data && data.length < size
    const lastPage = data?.[data.length - 1]
    // A failed page never lands in data; SWR's error retry fetches it again.
    const hasMore = !!lastPage && lastPage.length === pageSize

    // Leaving drops back to one page, so a return refetches only that page, not every page loaded.
    useEffect(() => () => {
        setSize(1)
    }, [setSize])

    const loadMore = useCallback(() => {
        if (!hasMore || isLoadingMore) return
        setSize((current) => current + 1)
    }, [hasMore, isLoadingMore, setSize])

    return { results, error, isLoading, loadMore }
}
