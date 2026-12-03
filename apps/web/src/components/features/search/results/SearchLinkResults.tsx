import { memo, useEffect } from 'react'
import { RowButton } from '@components/common/RowButton'
import { ResultMetaLine } from "@components/common/MessageResultBlock/ResultMetaLine"
import { Virtuoso } from 'react-virtuoso'
import { subscribeToLinkPreviewsUpdated } from '@stores/linkPreviews/linkPreviewEvents'
import _ from '@lib/translate'
import { getMessageAuthorId } from '@utils/messageUtils'
import { formatRelativeDate } from '@lib/date'
import { UserAvatar } from '@components/features/message/UserAvatar'
import { Skeleton } from '@components/ui/skeleton'
import ErrorBanner from '@components/ui/error-banner'
import { LinkSearchResult, useLinkSearch } from '@hooks/useLinkSearch'
import { UserData } from '@db'
import { WorkspaceFields } from '@hooks/useWorkspaces'
import { ChannelListItem, DMChannelListItem } from '@raven/types/common/ChannelListItem'
import { useMessageRowLookups } from '@hooks/useMessageRowLookups'
import type { SelectedNotification } from '@pages/notifications/NotificationChat'
import { RESULT_ROW_ACTIVE_CLASS } from '@components/common/MessageResultBlock/MessageResultBlock'
import { searchResultToSelection } from '@components/common/MessageResultBlock/searchResultToSelection'
import { cn } from '@lib/utils'
import { SearchFilters } from '../types'
import { NoResults } from '@components/common/ResultsEmpty'
import { LinkResultContent } from '@components/common/LinkResultBlock/LinkResultContent'

interface SearchLinkResultsProps {
    searchValue?: string
    filters: SearchFilters
    /** Opens the link's message in the right-pane split view. */
    onSelect: (selection: SelectedNotification) => void
    /** Open row id — highlights the active result. */
    selectedID?: string
}

const SearchLinkResults = ({ searchValue, filters, onSelect, selectedID }: SearchLinkResultsProps) => {
    const { results, isLoading, error, mutate } = useLinkSearch(searchValue, filters, 100)
    const { usersById, channelById, dmById, workspaceById } = useMessageRowLookups()

    // Through the in-app bus, not a socket listener of its own (see linkPreviewEvents).
    useEffect(() => subscribeToLinkPreviewsUpdated(() => mutate()), [mutate])

    if (error) return <div className="p-3"><ErrorBanner error={error} /></div>
    if (isLoading) return <LinkPreviewSkeletonList />
    if (results.length === 0) return <NoResults title={_('No links found')} overlay />

    return (
        <Virtuoso
            // Rows are the Tab stops and scroll into view; the scroller needs none.
            tabIndex={-1}
            data={results}
            style={{ height: '100%' }}
            initialItemCount={Math.min(results.length, 10)}
            computeItemKey={(idx, link) => link ? `${link.id}::${link.url}` : idx}
            itemContent={(_idx, link) => {
                // Results can shrink between renders (short-query fallback filters per
                // keystroke) while Virtuoso still holds the old index range — skip the
                // out-of-range frame; the next render drops the row.
                if (!link) return null
                // Display only: thread replies live in a thread channel, so resolve the
                // row's channel/avatar against the real (parent) channel. Routing is
                // handled separately by searchResultToSelection.
                const baseChannelId = link.parent_channel_id ?? link.channel_id
                const channel = channelById.get(baseChannelId)
                const dmChannel = dmById.get(baseChannelId)
                const peer = dmChannel ? usersById.get(dmChannel.peer_user_id) : undefined
                return (
                    <LinkResultRow
                        link={link}
                        user={usersById.get(getMessageAuthorId(link, link.author))}
                        channel={channel}
                        dmChannel={dmChannel}
                        peer={peer}
                        workspace={channel?.workspace ? workspaceById.get(channel.workspace) : undefined}
                        className={selectedID === link.id ? RESULT_ROW_ACTIVE_CLASS : undefined}
                        onClick={() => onSelect(searchResultToSelection({
                            messageID: link.id,
                            channelID: link.channel_id,
                            parentChannelID: link.parent_channel_id,
                            isThreadRoot: !!link.is_thread,
                            isDirectMessage: !!dmChannel,
                            peer,
                        }))}
                    />
                )
            }}
        />
    )
}

interface LinkResultRowProps {
    link: LinkSearchResult
    user?: UserData
    channel?: ChannelListItem
    dmChannel?: DMChannelListItem
    peer?: UserData
    workspace?: WorkspaceFields
    onClick: () => void
    className?: string
}

const LinkResultRowInner = ({ link, user, channel, dmChannel, peer, workspace, onClick, className }: LinkResultRowProps) => {
    const peerName = peer?.full_name ?? dmChannel?.peer_user_id ?? ''
    const relativeDate = formatRelativeDate(link.creation)

    return (
        // Inset rounded rows at every width, like the message and file results.
        <div className="px-2 py-0.5">
            <div
                className={cn(
                    "group relative flex gap-3 px-2 py-3 md:py-2 rounded transition-colors select-none hover:bg-surface-gray-3 active:bg-surface-gray-3 has-[>button:focus-visible]:bg-surface-gray-3",
                    className
                )}
            >
                <RowButton label={_('Jump to message with link: {0}', [link.title || link.url])} onClick={onClick} />
                {user && <UserAvatar user={user} size="md" showStatusIndicator={false} />}
                <div className="flex-1 min-w-0">
                    <ResultMetaLine
                        name={user?.full_name}
                        date={relativeDate}
                        workspace={workspace?.workspace_name}
                        channel={channel}
                        peerName={dmChannel ? peerName : undefined}
                    />

                    {/* The link block itself is shared with the channel
                        settings drawer — see LinkResultContent. */}
                    <div className="mt-2">
                        <LinkResultContent link={link} />
                    </div>
                </div>
            </div>
        </div>
    )
}

const LinkResultRow = memo(LinkResultRowInner)

const LinkPreviewSkeletonList = () => (
    <div className="flex w-full flex-col space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex gap-3 p-4">
                <Skeleton className="h-16 w-28 rounded-md shrink-0" />
                <div className="flex-1 space-y-2 min-w-0">
                    <Skeleton className="h-4" style={{ width: `${45 + (i % 4) * 15}%` }} />
                    <Skeleton className="h-3" style={{ width: '70%' }} />
                    <Skeleton className="h-3 w-24" />
                </div>
            </div>
        ))}
    </div>
)

export default SearchLinkResults
