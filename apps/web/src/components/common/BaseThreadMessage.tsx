import { MessageContent } from "@components/features/message/renderers/MessageContent"
import { DocumentLinkInline } from "@components/features/message/renderers/DocumentLinkRenderer"
import { UserAvatar } from "@components/features/message/UserAvatar"
import { ThreadChannelDetails } from "@components/features/threads/ThreadsList"
import { GroupedAvatars } from "@components/ui/grouped-avatars"
import { Skeleton } from "@components/ui/skeleton"
import { UserData } from "@db"
import { cn } from "@lib/utils"
import { getMessageAuthorId } from "@utils/messageUtils"
import _ from "@lib/translate"
import { Message } from "@raven/types/common/Message"
import { ThreadMessage } from "src/types/ThreadMessage"

interface BaseThreadMessageProps {
    user: UserData | null
    thread: ThreadMessage
    channelDetails: ThreadChannelDetails
    showConnectorLine?: boolean
    /** Live reply count (threadMetaStore). Falls back to the row's `reply_count` when absent. */
    replyCount?: number
    /** Shows an unread presence dot beside the reply count. */
    isUnread?: boolean
}

export const BaseThreadMessage = ({
    user,
    thread,
    channelDetails,
    replyCount,
    isUnread
}: BaseThreadMessageProps) => {
    const count = replyCount ?? thread.reply_count ?? 0
    return (
        <div className="relative">

            {/* Author and message */}
            <div className="flex items-start gap-3 relative z-10">
                <div className="shrink-0">
                    {user ? <UserAvatar user={user} size="md" /> : <div className="w-10 h-10 rounded-full bg-surface-gray-2" />}
                </div>
                <div className="flex-1 min-w-0">
                    <div className="font-medium text-content text-ink-gray-8 mb-1">
                        {/* A user missing from the store shows as their ID, like in the stream. */}
                        {user?.full_name || user?.name || getMessageAuthorId(thread, thread.owner) || _("User")}
                    </div>
                    {/* Mentions are INERT on mobile (max-md pointer-events-none): the
                        whole row is one tap target, and a live mention double-fired —
                        the tap opened the profile popover AND navigated the row, and
                        the popover outlived the page (portaled outside the layer that
                        went inert). Desktop keeps hover cards: hover never conflicts
                        with click navigation. Same rule as MessageResultBlock. */}
                    <div className="[&_p]:my-0 max-md:[&_.mention]:pointer-events-none">
                        {/* interactivePoll off: voting belongs in the thread, not its
                            list row — a click on the poll opens the thread instead. */}
                        <MessageContent message={thread as unknown as Message} showLinkPreview={false} showLinkedDocument={false} interactivePoll={false} />
                    </div>
                    {/* List rows stay compact: the doctype + id line, not the full card.
                        Darker ink than the default — this line is part of the row's
                        CONTENT here, not a footnote under a full card. */}
                    {thread.link_doctype && thread.link_document && (
                        <DocumentLinkInline
                            doctype={thread.link_doctype}
                            docname={thread.link_document}
                            className="mt-1 text-ink-gray-7"
                        />
                    )}
                </div>
            </div>

            {/* Participants and reply count. The row is always one avatar tall, so it never changes height. */}
            <div className="flex items-center gap-2 mt-3 ms-12 min-h-6 relative z-10">
                {channelDetails.isDirectMessage ? null : channelDetails.participantsLoading ? (
                    <ParticipantsSkeleton replied={count > 0} />
                ) : (
                    <GroupedAvatars users={channelDetails.participants} max={3} size="xs" />
                )}
                {count > 0 ? (
                    <span className={cn("text-xs text-ink-gray-8", isUnread ? "font-bold" : "font-semibold")}>
                        {count === 1 ? _("1 Reply") : _("{0} Replies", [String(count)])}
                    </span>
                ) : null}
            </div>
        </div>
    )
}

/**
 * Stands in for the avatars until the thread's members load, so the row keeps its height
 * and the reply count stays where it is. A thread with replies usually has two people in it.
 */
const ParticipantsSkeleton = ({ replied }: { replied: boolean }) => (
    <div className="flex -space-x-2">
        {[...Array(replied ? 2 : 1).keys()].map((index) => (
            <Skeleton key={index} className="h-6 w-6 rounded-full border-2 border-surface-base" />
        ))}
    </div>
)
