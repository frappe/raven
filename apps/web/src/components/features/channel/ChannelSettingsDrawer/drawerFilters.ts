/** The channel drawer's search filters, shared by its Threads, Files and Links tabs. */
export type DrawerFilters = {
    owner?: string
    /** Files only: group ids like "pdf". Cleared when the drawer leaves that tab. */
    file_type?: string[]
    /** Links only: cleared when the drawer leaves that tab. */
    link_provider?: string[]
}

/** Props of the drawer tabs that search: Threads, Files and Links. */
export type DrawerTabProps = {
    channelID: string
    filters: DrawerFilters
    onFiltersChange: (next: DrawerFilters) => void
}

/** The person to send to the server: the picker clears to 'all', which means anyone. */
export const ownerParam = (owner?: string) => (owner && owner !== "all" ? owner : undefined)

/** File types and sources each count once however many are picked, as on the search page. */
export const activeFilterCount = (filters: DrawerFilters) =>
    (ownerParam(filters.owner) ? 1 : 0) + (filters.file_type?.length ? 1 : 0) + (filters.link_provider?.length ? 1 : 0)

/** The filter that only one tab uses, by tab. */
const TAB_FILTERS: Record<string, "file_type" | "link_provider"> = { files: "file_type", links: "link_provider" }

/** A tab's own filter leaves with that tab; elsewhere it would count without filtering. */
export const onLeaveTab = (filters: DrawerFilters, nextTab: string): DrawerFilters => {
    const stale = Object.values(TAB_FILTERS).filter((key) => key !== TAB_FILTERS[nextTab] && filters[key] !== undefined)
    if (stale.length === 0) return filters
    const rest = { ...filters }
    for (const key of stale) delete rest[key]
    return rest
}
