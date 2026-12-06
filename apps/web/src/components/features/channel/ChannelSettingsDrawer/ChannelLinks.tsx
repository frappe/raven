import { useSetAtom } from 'jotai'
import { useEffect, useMemo, useState } from 'react'
import { Virtuoso } from 'react-virtuoso'
import { RowButton } from '@components/common/RowButton'
import { cn } from '@lib/utils'
import { NoResults, NothingYet } from '@components/common/ResultsEmpty'
import { LinkIcon } from 'lucide-react'
import { SearchField } from '@components/common/SearchField'
import { LinkResultContent } from '@components/common/LinkResultBlock/LinkResultContent'
import { channelDrawerAtom, makeMessageTarget, messageTargetAtom } from '@utils/channelAtoms'
import { useIsMobile } from '@hooks/use-mobile'
import { useDebounceValue } from 'usehooks-ts'
import { subscribeToLinkPreviewsUpdated } from '@stores/linkPreviews/linkPreviewEvents'
import _ from '@lib/translate'
import { Skeleton } from '@components/ui/skeleton'
import { ChannelMemberData, useChannelMembers } from '@hooks/useChannelMembers'
import { UserAvatar } from '@components/features/message/UserAvatar'
import { formatRelativeDate } from '@lib/date'
import ErrorBanner from '@components/ui/error-banner'
import { LinkSearchResult, useLinkSearch } from '@hooks/useLinkSearch'
import { DRAWER_CARD, TAB_SCROLLER } from './tabPanel'
import { DrawerFilterButton } from './DrawerFilterButton'
import { ownerParam, type DrawerTabProps } from './drawerFilters'

const ChannelLinks = ({ channelID, filters, onFiltersChange }: DrawerTabProps) => {
    const { members } = useChannelMembers(channelID)
    const membersByName = useMemo(() => new Map(members.map((member) => [member.name, member])), [members])
    const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null)
    // SearchField keeps its own text, so a keystroke re-renders only the field; the tab
    // re-renders once per settled query. The search hooks don't debounce, so this is the one.
    const [searchQuery, setSearchQuery] = useDebounceValue('', 200)
    const owner = ownerParam(filters.owner)
    const providers = filters.link_provider ?? []
    const isMobile = useIsMobile()

    const setMessageTarget = useSetAtom(messageTargetAtom(channelID))
    const setDrawerType = useSetAtom(channelDrawerAtom(channelID))

    // Clicking a link card jumps the stream to its message — the same
    // target atom every other entry point uses (pins, replies, deep
    // links). Every result is in THIS channel: the search is filtered by
    // channel_id, which matches direct channel messages only.
    const jumpToMessage = (messageID: string) => {
        setMessageTarget(makeMessageTarget(messageID))
        // Mobile: the drawer is a bottom sheet COVERING the stream —
        // dismiss it so the jump is actually visible. The desktop side
        // rail can stay open.
        if (isMobile) setDrawerType('')
    }

    const { results, isLoading, error, mutate } = useLinkSearch(searchQuery, {
        channel_id: channelID,
        link_provider: providers,
        owner,
        // A bot's message is stored under whoever triggered the bot.
        is_bot_message: owner ? 0 : undefined,
    }, 100)

    // Through the in-app bus, not a socket listener of its own (see linkPreviewEvents).
    useEffect(() => {
        return subscribeToLinkPreviewsUpdated((updatedChannelID) => {
            if (updatedChannelID === channelID) mutate()
        })
    }, [channelID, mutate])

    return (
        // Flex column: the filter row stays pinned; only the list below scrolls.
        <div className="flex flex-1 min-h-0 flex-col gap-3">
            {/* Search + filters */}
            <div className="flex shrink-0 items-center gap-2">
                <SearchField onChange={setSearchQuery} />
                <DrawerFilterButton channelID={channelID} filters={filters} onChange={onFiltersChange} showProviderFilter />
            </div>
            {error && <ErrorBanner error={error} />}
            {/* Virtuoso scrolls THIS element (customScrollParent), so the tab keeps its
                scroller: scroll-fade, safe-area padding and the drawer's drag handling. */}
            <div ref={setScrollerEl} className={TAB_SCROLLER}>
                {isLoading ? <LinkPreviewSkeletonList /> :
                    results.length === 0 ? (searchQuery || owner || providers.length > 0 ? <NoResults title={_("No links found")} /> : <NothingYet icon={LinkIcon} title={_("No links shared in this channel yet")} />) :
                        scrollerEl && (
                            <Virtuoso
                                customScrollParent={scrollerEl}
                                data={results}
                                overscan={200}
                                computeItemKey={(_index, link) => `${link.id}-${link.url}`}
                                itemContent={(_index, link) => (
                                    // Row gap lives INSIDE the item (padding, not margin) so Virtuoso measures it.
                                    <div className="pb-2">
                                        <LinkPreviewCard
                                            link={link}
                                            member={membersByName.get(link.author)}
                                            onClick={() => jumpToMessage(link.id)}
                                        />
                                    </div>
                                )}
                            />
                        )}
            </div>
        </div>
    )
}

const LinkPreviewSkeleton = ({ i = 0 }: { i?: number }) => {
    // Mirrors the real card: shared-by line, then the compact link block
    // (small thumb beside text).
    return (
        <div className={cn(DRAWER_CARD, "w-full space-y-2 p-3")}>
            <div className="flex items-center gap-1.5">
                <Skeleton className="size-4 rounded-full shrink-0" />
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-12" />
            </div>
            <div className="flex gap-3">
                <Skeleton className="h-14 w-24 rounded-md shrink-0" />
                <div className="flex-1 space-y-2 min-w-0">
                    <Skeleton className="h-4" style={{ width: `${45 + (i % 4) * 15}%` }} />
                    <Skeleton className="h-3 w-24" />
                </div>
            </div>
        </div>
    )
}

const LinkPreviewSkeletonList = () => {
    return (
        <div className="flex w-full flex-1 flex-col lg:mx-auto space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
                <LinkPreviewSkeleton key={i} i={i} />
            ))}
        </div>
    )
}

const LinkPreviewCard = ({ link, member, onClick }: {
    link: LinkSearchResult,
    member?: ChannelMemberData,
    /** Jumps the stream to the link's message. */
    onClick: () => void,
}) => {
    return (
        <div className={cn(DRAWER_CARD, "group relative w-full p-3 transition-colors hover:bg-surface-gray-1")}>
            <RowButton label={_('Jump to message with link: {0}', [link.title || link.url])} onClick={onClick} />

            <div className="space-y-2">
                {/* Who shared it and when — the link block below is the same
                    one the search Links tab renders. */}
                <div className="flex items-center gap-1.5 text-xs text-ink-gray-4">
                    {member && <>
                        <UserAvatar
                            user={member}
                            size="xs"
                            showStatusIndicator={false}
                        />
                        <span className="truncate text-ink-gray-6">{member.full_name}</span>
                        <span>·</span>
                    </>}
                    <span className="shrink-0">{formatRelativeDate(link.creation)}</span>
                </div>
                {/* compact: the drawer is too narrow for banners and wide thumbs. */}
                <LinkResultContent link={link} compact />
            </div>
        </div>
    )
}

export default ChannelLinks
