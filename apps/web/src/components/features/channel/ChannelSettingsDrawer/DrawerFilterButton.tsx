import { ListFilter } from 'lucide-react'
import _ from '@lib/translate'
import { Button } from '@components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover'
import { DrawerContent, DrawerDescription, DrawerNested, DrawerTitle, DrawerTrigger } from '@components/ui/drawer'
import { SearchFiltersBar } from '@components/features/search/SearchFiltersBar'
import { SearchFiltersSheet } from '@components/features/search/SearchFiltersSheet'
import { useIsMobile } from '@hooks/use-mobile'
import { activeFilterCount, ownerParam, type DrawerFilters } from './drawerFilters'

interface DrawerFilterButtonProps {
    channelID: string
    filters: DrawerFilters
    onChange: (next: DrawerFilters) => void
    /** Files only. */
    showFileTypeFilter?: boolean
    /** Links only. */
    showProviderFilter?: boolean
}

const noop = () => {}

/** A drawer tab's filters: the search page's panels, scoped to this channel. */
export const DrawerFilterButton = ({ channelID, filters, onChange, showFileTypeFilter, showProviderFilter }: DrawerFilterButtonProps) => {
    const isMobile = useIsMobile()
    const count = activeFilterCount(filters)

    // The fixed channel_id also makes the panels list this channel's members.
    const panelProps = {
        filters: { channel_id: channelID, owner: filters.owner, file_type: filters.file_type, link_provider: filters.link_provider },
        channels: [],
        dmChannels: [],
        onChannelChange: noop,
        onFileTypeChange: (value: string[]) => onChange({ ...filters, file_type: value }),
        onUserChange: (value: string) => onChange({ ...filters, owner: ownerParam(value) }),
        onProviderChange: (value: string[]) => onChange({ ...filters, link_provider: value }),
        showFileTypeFilter,
        showProviderFilter,
        hideChannelFilter: true,
        excludeBots: true,
    }

    const trigger = (
        // Matches the search field beside it: 36px on phones, 32px on desktop.
        // The label replaces the button's content, so it carries the count the dot shows.
        <Button
            variant="subtle"
            size="sm"
            isIconButton
            aria-label={count > 0 ? _("Filters, {0} on", [String(count)]) : _("Filters")}
            className="relative size-9 md:size-8 shrink-0"
        >
            <ListFilter />
            {count > 0 && (
                <span className="absolute -top-1.5 -end-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-surface-gray-10 px-1 text-[10px] leading-none text-ink-gray-1">
                    {count}
                </span>
            )}
        </Button>
    )

    if (isMobile) {
        return (
            // Nested: it opens from inside the drawer's own sheet, so vaul stacks them.
            <DrawerNested>
                <DrawerTrigger asChild>{trigger}</DrawerTrigger>
                <DrawerContent className="max-h-[85dvh]">
                    <DrawerTitle className="px-4 pb-3 pt-1 text-start text-2xl-semibold text-ink-gray-9">
                        {_("Filters")}
                    </DrawerTitle>
                    <DrawerDescription className="sr-only">{_("Narrow this channel's results by person or source")}</DrawerDescription>
                    <SearchFiltersSheet {...panelProps} onClearAll={() => onChange({})} />
                </DrawerContent>
            </DrawerNested>
        )
    }

    return (
        <Popover>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-3">
                <SearchFiltersBar {...panelProps} />
            </PopoverContent>
        </Popover>
    )
}
