import { useCallback, useMemo, useState } from 'react'
import { cn } from '@lib/utils'
import { NoResults, NothingYet } from '@components/common/ResultsEmpty'
import { MessagesSquare } from 'lucide-react'
import { SearchField } from '@components/common/SearchField'
import type { FrappeError } from 'frappe-react-sdk'
import { Virtuoso } from 'react-virtuoso'
import { NavLink, useLocation } from 'react-router-dom'
import { useSetAtom } from 'jotai'
import { useDebounceValue } from 'usehooks-ts'
import _ from '@lib/translate'
import { UserAvatar } from '@components/features/message/UserAvatar'
import { SearchHighlightedText } from '@components/features/message/renderers/SearchTextRenderer'
import { Skeleton } from '@components/ui/skeleton'
import { channelDrawerAtom } from '@utils/channelAtoms'
import { threadLinkFor } from '@utils/routes'
import { useChannelById } from '@stores/channels/useChannelList'
import { useSqliteSearch } from '@hooks/useSqliteSearch'
import { useChannelThreads, type ChannelThreadRow } from '@hooks/useChannelThreads'
import { useChannelMembers, type ChannelMemberData } from '@hooks/useChannelMembers'
import { formatRelativeDate } from '@lib/date'
import ErrorBanner from '@components/ui/error-banner'
import { DRAWER_CARD, TAB_SCROLLER } from './tabPanel'
import { DrawerFilterButton } from './DrawerFilterButton'
import { ownerParam, type DrawerTabProps } from './drawerFilters'

const ChannelThreads = ({ channelID, filters, onFiltersChange }: DrawerTabProps) => {
    // SearchField keeps its own text, so a keystroke re-renders only the field; the tab
    // re-renders once per settled query. The search hooks don't debounce, so this is the one.
    const [searchQuery, setSearchQuery] = useDebounceValue('', 200)
    const query = searchQuery.trim()
    const owner = ownerParam(filters.owner)

    return (
        // Flex column: the search bar stays pinned; only the list below scrolls.
        <div className="flex flex-1 min-h-0 flex-col gap-3">
            <div className="flex shrink-0 items-center gap-2">
                <SearchField onChange={setSearchQuery} />
                <DrawerFilterButton channelID={channelID} filters={filters} onChange={onFiltersChange} />
            </div>
            {/* Each list remounts per channel, query and person: its hook refetches on mount. */}
            {query
                ? <SearchedThreads key={`${channelID}:${query}:${owner ?? ''}`} channelID={channelID} query={query} owner={owner} />
                : <RecentThreads key={`${channelID}:${owner ?? ''}`} channelID={channelID} owner={owner} />}
        </div>
    )
}

/** The empty-box list, from MariaDB: the search index can only full-scan for it. */
const RecentThreads = ({ channelID, owner }: { channelID: string; owner?: string }) => (
    <ThreadList
        channelID={channelID}
        {...useChannelThreads(channelID, owner)}
        empty={owner ? <NoResults title={_("No threads found")} /> : <NothingYet icon={MessagesSquare} title={_("No threads in this channel yet")} />}
    />
)

const SearchedThreads = ({ channelID, query, owner }: { channelID: string; query: string; owner?: string }) => (
    <ThreadList
        channelID={channelID}
        // A bot's message is stored under whoever triggered the bot; [0] because a falsy filter is skipped.
        {...useSqliteSearch(query, { channel_id: channelID, is_thread: 1, owner, is_bot_message: owner ? [0] : undefined })}
        empty={<NoResults title={_("No threads found")} />}
    />
)

interface ThreadListProps {
    channelID: string
    results: ChannelThreadRow[]
    isLoading: boolean
    isLoadingMore: boolean
    error?: FrappeError
    loadMore: () => void
    empty: React.ReactNode
}

const ThreadList = ({ channelID, results, isLoading, isLoadingMore, error, loadMore, empty }: ThreadListProps) => {
    const { members } = useChannelMembers(channelID)
    // The thread opens where this drawer sits, so the drawer closes (as ThreadMessage does).
    const setDrawerType = useSetAtom(channelDrawerAtom(channelID))
    const closeDrawer = useCallback(() => setDrawerType(''), [setDrawerType])
    const { pathname } = useLocation()
    // From the channel record: this drawer also opens inside search and notification panes.
    const channel = useChannelById(channelID)
    const membersByName = useMemo(() => new Map(members.map((member) => [member.name, member])), [members])
    // Virtuoso scrolls THIS element (customScrollParent), so the tab keeps its scroller:
    // scroll-fade, safe-area padding and the drawer's drag handling stay on it.
    const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null)

    return (
        <>
            {/* A later page failing keeps the rows already shown; SWR retries that page. */}
            {!!error && results.length === 0 && <ErrorBanner error={error} />}
            <div ref={setScrollerEl} className={TAB_SCROLLER}>
                {isLoading ? <ThreadCardSkeletons count={4} /> :
                    results.length === 0 ? (!error && empty) :
                        scrollerEl && (
                            <Virtuoso
                                customScrollParent={scrollerEl}
                                data={results}
                                overscan={200}
                                endReached={loadMore}
                                computeItemKey={(_index, thread) => thread.name}
                                itemContent={(_index, thread) => (
                                    // Row gap lives INSIDE the item (padding, not margin) so Virtuoso measures it.
                                    <div className="pb-2">
                                        <ThreadCard
                                            thread={thread}
                                            member={membersByName.get(thread.author)}
                                            {...threadLinkFor(thread.name, channel, pathname)}
                                            onOpen={closeDrawer}
                                        />
                                    </div>
                                )}
                            />
                        )}
                {/* Next-page placeholder, shaped like one card. */}
                {isLoadingMore && <ThreadCardSkeletons count={1} />}
            </div>
        </>
    )
}

interface ThreadCardProps {
    thread: ChannelThreadRow
    member?: ChannelMemberData
    to: string
    replace: boolean
    onOpen: () => void
}

const ThreadCard = ({ thread, member, to, replace, onOpen }: ThreadCardProps) => (
    <NavLink
        to={to}
        replace={replace}
        onClick={onOpen}
        className={cn(DRAWER_CARD, "group block w-full p-3 transition-colors hover:bg-surface-gray-1")}>
        <div className="flex items-start justify-between gap-3 mb-1 min-w-0">
            <div className="flex items-center gap-2 flex-1 min-w-0">
                {/* Escaped text with search highlights: content is what the sender typed, never markup. */}
                <h3 className="text-p-sm text-ink-gray-8 truncate">
                    <SearchHighlightedText content={thread.content} />
                </h3>
            </div>
        </div>
        <div className="flex items-center gap-2 text-xs leading-snug text-ink-gray-5 pt-1">
            {member && <>
                <UserAvatar user={member} size="xs" showStatusIndicator={false} />
                <span>{member.full_name}</span>
                <span aria-hidden="true">·</span>
            </>}
            <span>{formatRelativeDate(thread.creation)}</span>
        </div>
    </NavLink>
)

/** Loading cards shaped like ThreadCard, so the swap to real rows doesn't shift the list. */
const ThreadCardSkeletons = ({ count }: { count: number }) => (
    <div className="space-y-2 pb-2">
        {Array.from({ length: count }).map((_item, index) => (
            <div key={index} className={cn(DRAWER_CARD, "space-y-2 p-3")}>
                <Skeleton className="h-4" style={{ width: `${55 + (index % 3) * 15}%` }} />
                <div className="flex items-center gap-2">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-3 w-24" />
                </div>
            </div>
        ))}
    </div>
)

export default ChannelThreads
