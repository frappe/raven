import { memo } from "react"
import { ResultMetaLine } from "@components/common/MessageResultBlock/ResultMetaLine"
import { Message } from "@raven/types/common/Message"
import { ChannelListItem, DMChannelListItem } from "@raven/types/common/ChannelListItem"
import { UserData } from "@db"
import { WorkspaceFields } from "@hooks/useWorkspaces"
import { UserAvatar } from "@components/features/message/UserAvatar"
import { MessageContent, MessageBody } from "@components/features/message/renderers/MessageContent"
import { isSearchSnippet } from "@components/features/message/renderers/searchSnippet"
import { formatRelativeDate } from "@lib/date"
import { cn } from "@lib/utils"

/** Pass via `className` to mark the open/selected row in a split view (search, etc.). */
export const RESULT_ROW_ACTIVE_CLASS = "bg-surface-elevation-3 hover:bg-surface-elevation-3 active:bg-surface-elevation-3 shadow-sm"

interface MessageResultBlockProps {
    message: Message
    /** Author of the message — resolved at parent (e.g. via a users Map). */
    user?: UserData
    /** Channel context — non-null for channel messages. */
    channel?: ChannelListItem
    /** DM channel context — non-null for DM messages. */
    dmChannel?: DMChannelListItem
    /** Peer user when message lives in a DM. */
    peer?: UserData
    /** Workspace the channel belongs to. */
    workspace?: WorkspaceFields
    onClick?: () => void
    className?: string
    /** Unread notification-row treatment: semibold author and body, avatar dot. */
    unread?: boolean
    /** Extra row under the body (e.g. the reminder note). */
    footer?: React.ReactNode
}

const MessageResultBlockInner = ({ message, user, channel, dmChannel, peer, workspace, onClick, className, unread, footer }: MessageResultBlockProps) => {

    const handleKeyDown = onClick
        ? (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick()
            }
        }
        : undefined

    const relativeDate = formatRelativeDate(message.creation)
    const peerName = peer?.full_name ?? dmChannel?.peer_user_id ?? ""

    // Spacing wrapper + rounded shell, mirroring the notifications list rows.
    return (
        <div className="px-2 py-0.5">
            <div
                role={onClick ? "button" : undefined}
                tabIndex={onClick ? 0 : undefined}
                onClick={onClick}
                onKeyDown={handleKeyDown}
                className={cn(
                    "group flex gap-3 px-2 py-3 md:py-2 rounded transition-colors text-left select-none",
                    onClick && "cursor-pointer hover:bg-surface-gray-3 active:bg-surface-gray-3 focus-visible:bg-surface-gray-3",
                    className
                )}
            >
                {user && (
                    <div className="relative shrink-0 self-start">
                        <UserAvatar user={user} size="md" showStatusIndicator={false} />
                        {unread && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-surface-blue-5" />}
                    </div>
                )}
                <div className="flex-1 min-w-0">
                    <ResultMetaLine
                        name={user?.full_name}
                        strong={unread}
                        date={relativeDate}
                        workspace={workspace?.workspace_name}
                        channel={channel}
                        peerName={dmChannel ? peerName : undefined}
                    />
                    {/* Mentions are INERT on mobile — a live mention double-fired (popover +
                        row navigation), and the popover outlived the inerted layer. Same
                        rule as BaseThreadMessage. Unread also bolds the body — the name
                        alone was easy to miss. */}
                    <div className={cn("mt-1 [&_p]:my-0 max-md:[&_.mention]:pointer-events-none", unread && "font-semibold [&_p]:text-ink-gray-9")}>
                        {/* Polls: render the FTS snippet (question + options, with <mark>
                            highlights) instead of the live poll card — a votable card in a
                            search list would fire get_poll per row and drop the highlight. */}
                        {message.message_type === "Poll"
                            ? <MessageBody content={message.text} snippet={isSearchSnippet(message)} />
                            : <MessageContent message={message} showLinkPreview={false} showLinkedDocument={false} />}
                    </div>
                    {footer}
                </div>
            </div>
        </div>
    )
}

export const MessageResultBlock = memo(MessageResultBlockInner)
