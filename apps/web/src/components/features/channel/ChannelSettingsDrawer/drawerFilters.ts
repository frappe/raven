/** The channel drawer's search filters, shared by its Threads, Files and Links tabs. */
export type DrawerFilters = {
    owner?: string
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

/** Sources count once however many are picked, as on the search page. */
export const activeFilterCount = (filters: DrawerFilters) =>
    (ownerParam(filters.owner) ? 1 : 0) + (filters.link_provider?.length ? 1 : 0)

/** Sources only narrow links, so they leave with that tab; elsewhere they'd count without filtering. */
export const onLeaveTab = (filters: DrawerFilters, nextTab: string): DrawerFilters => {
    if (nextTab === "links" || filters.link_provider === undefined) return filters
    const { link_provider: _sources, ...rest } = filters
    return rest
}
