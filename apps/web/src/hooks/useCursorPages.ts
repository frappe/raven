import { FrappeConfig, FrappeContext, useSWRInfinite } from "frappe-react-sdk"
import { useCallback, useContext, useEffect, useMemo } from "react"

type Params = Record<string, string | number | undefined>

type PageKey = Params & {
    api: string
    limit: number
    cursor_creation?: string
    cursor_id?: string
}

/**
 * Rows of a newest-first endpoint, one page at a time: call `loadMore` as the list nears its end.
 * The endpoint takes `limit`, `cursor_creation` and `cursor_id`, and returns rows older than the cursor row.
 *
 * Callers remount it when `params` change (a `key`): it refetches its first page on mount,
 * so a repeated query shows new rows instead of the cached ones.
 *
 * @param idField - The row field the endpoint compares against `cursor_id`.
 */
export const useCursorPages = <Row extends { creation: string }>(
    api: string,
    params: Params,
    idField: keyof Row & string,
    pageSize: number = 50,
) => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    // A string, so the page keys stay equal across renders for the same params.
    const paramsKey = JSON.stringify(params)

    const getKey = useCallback(
        (_pageIndex: number, previousPage: Row[] | null): PageKey | null => {
            // A short page means the previous fetch drained the set.
            if (previousPage && previousPage.length < pageSize) return null
            const last = previousPage?.[previousPage.length - 1]
            return {
                ...JSON.parse(paramsKey),
                api,
                limit: pageSize,
                cursor_creation: last?.creation,
                cursor_id: last ? String(last[idField]) : undefined,
            }
        },
        [api, paramsKey, idField, pageSize],
    )

    const { data, error, isLoading, size, setSize } = useSWRInfinite<Row[]>(
        getKey,
        ({ api, ...rest }: PageKey) => call.get<{ message: Row[] }>(api, rest).then((res) => res.message),
        {
            revalidateOnFocus: false,
            revalidateIfStale: false,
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

    return { results, error, isLoading, isLoadingMore, loadMore }
}
