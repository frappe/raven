import { useMemo } from 'react'
import { Virtuoso } from 'react-virtuoso'
import { NextPageFooter } from './NextPageFooter'
import { useSqliteSearch } from '@hooks/useSqliteSearch'
import { MessageListSkeleton } from '@components/features/dm-channel/DirectMessagePageSkeleton'
import _ from '@lib/translate'
import { getMessageAuthorId } from '@utils/messageUtils'
import ErrorBanner from '@components/ui/error-banner'
import { MessageResultBlock, RESULT_ROW_ACTIVE_CLASS } from '@components/common/MessageResultBlock/MessageResultBlock'
import { searchResultToMessage } from '@components/common/MessageResultBlock/searchResultToMessage'
import { searchResultToSelection } from '@components/common/MessageResultBlock/searchResultToSelection'
import { useMessageRowLookups } from '@hooks/useMessageRowLookups'
import type { SelectedNotification } from '@pages/notifications/NotificationChat'
import { SearchFilters } from '../types'
import { NoResults } from '@components/common/ResultsEmpty'

const LIST_COMPONENTS = { Footer: NextPageFooter }

interface SearchMessageResultsProps {
    searchValue?: string
    filters: SearchFilters
    /** Opens the message in the right-pane split view. */
    onSelect: (selection: SelectedNotification) => void
    /** Open row id — highlights the active result. */
    selectedID?: string
}

const SearchMessageResults = ({ searchValue, filters, onSelect, selectedID }: SearchMessageResultsProps) => {
    const { results, isLoading, isLoadingMore, error, loadMore } = useSqliteSearch(
        searchValue,
        { ...filters, message_type: filters.message_type || 'Text' },
    )

    const { usersById, channelById, dmById, workspaceById } = useMessageRowLookups()
    // Stable unless the flag flips: Virtuoso re-renders every row when context changes.
    const footerContext = useMemo(() => ({ loadingMore: isLoadingMore }), [isLoadingMore])

    // A later page failing keeps the rows already shown; SWR retries that page.
    if (error && results.length === 0) return <div className="p-3"><ErrorBanner error={error} /></div>
    if (isLoading) return <MessageListSkeleton />
    if (results.length === 0) return <NoResults title={_('No messages found')} overlay />

    return (
        <Virtuoso
            // Rows are the Tab stops and scroll into view; the scroller needs none.
            tabIndex={-1}
            data={results}
            style={{ height: '100%' }}
            endReached={loadMore}
            components={LIST_COMPONENTS}
            context={footerContext}
            initialItemCount={Math.min(results.length, 10)}
            computeItemKey={(idx, r) => r?.id ?? idx}
            itemContent={(_idx, r) => {
                // Results can shrink between renders (short-query fallback filters per
                // keystroke) while Virtuoso still holds the old index range — skip the
                // out-of-range frame; the next render drops the row.
                if (!r) return null
                // Display only: thread replies live in a thread channel, so resolve the
                // row's channel/avatar against the real (parent) channel. Routing is
                // handled separately by searchResultToSelection.
                const baseChannelId = r.parent_channel_id ?? r.channel_id
                const channel = channelById.get(baseChannelId)
                const dmChannel = dmById.get(baseChannelId)
                const peer = dmChannel ? usersById.get(dmChannel.peer_user_id) : undefined
                return (
                    <MessageResultBlock
                        message={searchResultToMessage(r)}
                        user={usersById.get(getMessageAuthorId(r, r.author))}
                        channel={channel}
                        dmChannel={dmChannel}
                        peer={peer}
                        workspace={channel?.workspace ? workspaceById.get(channel.workspace) : undefined}
                        className={selectedID === r.name ? RESULT_ROW_ACTIVE_CLASS : undefined}
                        onClick={() => onSelect(searchResultToSelection({
                            messageID: r.name,
                            channelID: r.channel_id,
                            parentChannelID: r.parent_channel_id,
                            isThreadRoot: !!r.is_thread,
                            isDirectMessage: !!dmChannel,
                            peer,
                        }))}
                    />
                )
            }}
        />
    )
}

export default SearchMessageResults
