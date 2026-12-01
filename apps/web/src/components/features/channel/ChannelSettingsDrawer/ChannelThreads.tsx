import { useCallback, useMemo, useState } from 'react'
import type { FrappeError } from 'frappe-react-sdk'
import { SearchIcon } from 'lucide-react'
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
import { Input } from '@components/ui/input'
import { InputGroup, InputGroupAddon } from '@components/ui/input-group'
import { TAB_SCROLLER } from './tabPanel'
import { DrawerFilterButton } from './DrawerFilterButton'
import { ownerParam, type DrawerTabProps } from './drawerFilters'

const ChannelThreads = ({ channelID, filters, onFiltersChange }: DrawerTabProps) => {
    // Debounced at the INPUT (uncontrolled below): keystrokes render nothing;
    // the tab re-renders once per settled query.
    const [searchQuery, setSearchQuery] = useDebounceValue('', 200)
    const query = searchQuery.trim()
    const owner = ownerParam(filters.owner)

    return (
        // Flex column: the search bar stays pinned; only the list below scrolls.
        <div className="flex flex-1 min-h-0 flex-col gap-3">
            <div className="flex shrink-0 items-center gap-2">
                <InputGroup className="h-9 md:h-8">
                    <InputGroupAddon>
                        <SearchIcon />
                    </InputGroupAddon>
                    <Input
                        inputSize="sm"
                        className="h-full text-xl md:text-base"
                        placeholder={_("Search...")}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </InputGroup>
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
        emptyText={owner ? _("No threads found matching your search.") : _("No threads in this channel yet.")}
    />
)

const SearchedThreads = ({ channelID, query, owner }: { channelID: string; query: string; owner?: string }) => (
    <ThreadList
        channelID={channelID}
        // A bot's message is stored under whoever triggered the bot; [0] because a falsy filter is skipped.
        {...useSqliteSearch(query, { channel_id: channelID, is_thread: 1, owner, is_bot_message: owner ? [0] : undefined })}
        emptyText={_("No threads found matching your search.")}
    />
)

interface ThreadListProps {
    channelID: string
    results: ChannelThreadRow[]
    isLoading: boolean
    isLoadingMore: boolean
    error?: FrappeError
    loadMore: () => void
    emptyText: string
}

const ThreadList = ({ channelID, results, isLoading, isLoadingMore, error, loadMore, emptyText }: ThreadListProps) => {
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
                    results.length === 0 ? (!error && <div className="text-p-sm text-ink-gray-4 text-center py-8">{emptyText}</div>) :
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
        className="group block p-3 border border-outline-gray-1 rounded-md hover:bg-surface-gray-1 transition-colors w-full">
        <div className="flex items-start justify-between gap-3 mb-1 min-w-0">
            <div className="flex items-center gap-2 flex-1 min-w-0">
                {/* Escaped text with search highlights: content is what the sender typed, never markup. */}
                <h3 className="text-p-sm text-ink-gray-8 truncate">
                    <SearchHighlightedText content={thread.content} />
                </h3>
            </div>
        </div>
        <div className="flex items-center gap-2 text-xs leading-nug text-ink-gray-5 pt-1">
            {member && <>
                <UserAvatar user={member} size="xs" showStatusIndicator={false} />
                <span>{member.full_name}</span>
                <span aria-hidden="true">•</span>
            </>}
            <span>{formatRelativeDate(thread.creation)}</span>
        </div>
    </NavLink>
)

/** Loading cards shaped like ThreadCard, so the swap to real rows doesn't shift the list. */
const ThreadCardSkeletons = ({ count }: { count: number }) => (
    <div className="space-y-2 pb-2">
        {Array.from({ length: count }).map((_item, index) => (
            <div key={index} className="p-3 border border-outline-gray-1 rounded-md space-y-2">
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
