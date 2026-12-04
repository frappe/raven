import { memo, useMemo } from 'react'
import { NextPageFooter } from './NextPageFooter'
import { compactSnippet } from "@components/features/message/renderers/searchSnippet"
import { ResultMetaLine } from "@components/common/MessageResultBlock/ResultMetaLine"
import { Virtuoso } from 'react-virtuoso'
import _ from '@lib/translate'
import { FileImage } from '@components/common/FileImage'
import { getMessageAuthorId } from '@utils/messageUtils'
import { formatRelativeDate } from '@lib/date'
import { useSqliteSearch, SearchResult } from '@hooks/useSqliteSearch'
import { useMessageRowLookups } from '@hooks/useMessageRowLookups'
import { UserAvatar } from '@components/features/message/UserAvatar'
import FileTypeIcon from '@components/common/FileIcons/FileTypeIcon'
import { MessageListSkeleton } from '@components/features/dm-channel/DirectMessagePageSkeleton'
import ErrorBanner from '@components/ui/error-banner'
import { formatBytes } from '@lib/file'
import { UserData } from '@db'
import { WorkspaceFields } from '@hooks/useWorkspaces'
import { ChannelListItem, DMChannelListItem } from '@raven/types/common/ChannelListItem'
import type { SelectedNotification } from '@pages/notifications/NotificationChat'
import { RESULT_ROW_ACTIVE_CLASS } from '@components/common/MessageResultBlock/MessageResultBlock'
import { searchResultToSelection } from '@components/common/MessageResultBlock/searchResultToSelection'
import { cn } from '@lib/utils'
import { SearchFilters } from '../types'
import { NoResults } from '@components/common/ResultsEmpty'
import { SearchHighlightedText, stripSearchHighlights } from '@components/features/message/renderers/SearchTextRenderer'

const LIST_COMPONENTS = { Footer: NextPageFooter }

interface SearchFileResultsProps {
    searchValue?: string
    filters: SearchFilters
    /** Opens the file's message in the right-pane split view. */
    onSelect: (selection: SelectedNotification) => void
    /** Open row id — highlights the active result. */
    selectedID?: string
}

const SearchFileResults = ({ searchValue, filters, onSelect, selectedID }: SearchFileResultsProps) => {
    const { results, isLoading, isLoadingMore, error, loadMore } = useSqliteSearch(
        searchValue,
        { ...filters, message_type: filters.message_type || ['File', 'Image'] },
    )
    const { usersById, channelById, dmById, workspaceById } = useMessageRowLookups()
    // Stable unless the flag flips: Virtuoso re-renders every row when context changes.
    const footerContext = useMemo(() => ({ loadingMore: isLoadingMore }), [isLoadingMore])

    // A later page failing keeps the rows already shown; SWR retries that page.
    if (error && results.length === 0) return <div className="p-3"><ErrorBanner error={error} /></div>
    if (isLoading) return <MessageListSkeleton />
    if (results.length === 0) return <NoResults title={_('No files found')} overlay />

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
            computeItemKey={(idx, file) => file ? `${file.id}::${file.internal_link ?? ''}` : idx}
            itemContent={(_idx, file) => {
                // Results can shrink between renders (short-query fallback filters per
                // keystroke) while Virtuoso still holds the old index range — skip the
                // out-of-range frame; the next render drops the row.
                if (!file) return null
                // Display only: thread replies live in a thread channel, so resolve the
                // row's channel/avatar against the real (parent) channel. Routing is
                // handled separately by searchResultToSelection.
                const baseChannelId = file.parent_channel_id ?? file.channel_id
                const channel = channelById.get(baseChannelId)
                const dmChannel = dmById.get(baseChannelId)
                const peer = dmChannel ? usersById.get(dmChannel.peer_user_id) : undefined
                return (
                    <FileResultRow
                        file={file}
                        user={usersById.get(getMessageAuthorId(file, file.author))}
                        channel={channel}
                        dmChannel={dmChannel}
                        peer={peer}
                        workspace={channel?.workspace ? workspaceById.get(channel.workspace) : undefined}
                        className={selectedID === file.name ? RESULT_ROW_ACTIVE_CLASS : undefined}
                        onClick={() => onSelect(searchResultToSelection({
                            messageID: file.name,
                            channelID: file.channel_id,
                            parentChannelID: file.parent_channel_id,
                            isThreadRoot: !!file.is_thread,
                            isDirectMessage: !!dmChannel,
                            peer,
                        }))}
                    />
                )
            }}
        />
    )
}

interface FileResultRowProps {
    file: SearchResult
    user?: UserData
    channel?: ChannelListItem
    dmChannel?: DMChannelListItem
    peer?: UserData
    workspace?: WorkspaceFields
    onClick: () => void
    className?: string
}

const FileResultRowInner = ({ file, user, channel, dmChannel, peer, workspace, onClick, className }: FileResultRowProps) => {
    const peerName = peer?.full_name ?? dmChannel?.peer_user_id ?? ''
    const isImage = file.message_type === 'Image'
    // The title is an FTS snippet: the matched terms come wrapped in <mark>, so the plain
    // filename has to be recovered before anything parses or re-displays it. The extension
    // is the reason this matters beyond looks — a match on "pdf" would otherwise leave the
    // ext as "pdf</mark>".
    const plainTitle = stripSearchHighlights(file.title ?? '')
    const ext = (file.file_type || plainTitle.split('.').pop() || '').toLowerCase()
    const sizeLabel = file.file_size ? formatBytes(file.file_size) : null
    const relativeDate = formatRelativeDate(file.creation)

    return (
        <div className="px-2 py-0.5">
            <div
                role="button"
                tabIndex={0}
                onClick={onClick}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}
                className={cn(
                    "group flex gap-3 px-2 py-3 md:py-2 rounded transition-colors text-start select-none cursor-pointer hover:bg-surface-gray-3 active:bg-surface-gray-3 focus-visible:bg-surface-gray-3",
                    className
                )}
            >
                {user && <UserAvatar user={user} size="md" showStatusIndicator={false} />}
                <div className="flex-1 min-w-0">
                    <ResultMetaLine
                        name={user?.full_name}
                        date={relativeDate}
                        workspace={workspace?.workspace_name}
                        channel={channel}
                        peerName={dmChannel ? peerName : undefined}
                    />

                    {/* The match is in the message sent with the file: show it, so the result explains itself.
                        Skipped when that text is just the file's name, already the title below. */}
                    {file.content?.includes('<mark>') && stripSearchHighlights(file.content).trim() !== plainTitle && (
                        <p className="mt-1 line-clamp-2 text-p-sm text-ink-gray-6 whitespace-pre-wrap wrap-break-words">
                            <SearchHighlightedText content={compactSnippet(file.content)} />
                        </p>
                    )}
                    <div className="flex gap-2 items-center mt-2">
                        {isImage && file.internal_link ? (
                            <FileImage
                                src={file.internal_link}
                                alt={plainTitle}
                                className="w-8 h-8 object-cover rounded border border-outline-gray-2 shrink-0 bg-surface-gray-2"
                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                            />
                        ) : (
                            <FileTypeIcon fileType={ext} size="xl" />
                        )}
                        <div className="flex-1 min-w-0">
                            <h3 className="text-content font-medium text-ink-gray-8 truncate">
                                {file.title ? <SearchHighlightedText content={file.title} /> : _('Untitled')}
                            </h3>
                            <div className="flex items-center gap-1.5 text-xs text-ink-gray-4 mt-0.5">
                                {ext && <span className="uppercase">{ext}</span>}
                                {ext && sizeLabel && <span>·</span>}
                                {sizeLabel && <span>{sizeLabel}</span>}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

const FileResultRow = memo(FileResultRowInner)

export default SearchFileResults
