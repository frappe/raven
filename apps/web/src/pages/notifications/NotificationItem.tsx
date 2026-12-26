import { fileSrc } from "@hooks/useFileSrc"
import { Fragment, memo, useRef } from "react"
import { AtSign, CheckCheck, SmilePlus, UserRound, type LucideIcon } from "lucide-react"
import { cn } from "@lib/utils"
import { UnreadDot } from "@components/common/UnreadDot"
import { hapticTick } from "@utils/haptics"
import { type NotificationObject } from "@stores/notifications/reducers"
import { LeavingRow } from "@components/common/LeavingRow"
import { UserAvatar } from "@components/features/message/UserAvatar"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import { formatRelativeDate } from "@lib/date"
import { formatNameList } from "@lib/nameList"
import { getMessageTeaser } from "@utils/messageUtils"
import _, { withElements } from "@lib/translate"
import { lineSign } from "@lib/locale"
import { useDirection } from "@components/ui/direction"
import RichTextRenderer from "@components/features/message/renderers/RichTextRenderer"
import { LinkPreviewsOff } from "@components/features/message/renderers/linkPreviewsOff"
import type { UserData } from "@db"
import { getMessageAuthorId } from "@utils/messageUtils"
import type { SelectedNotification } from "./NotificationChat"

const ChannelContext = ({
    notification,
}: {
    notification: Pick<NotificationObject, "is_thread" | "is_direct_message" | "channel_type" | "channel_name">
}) => {
    if (notification.is_thread) {
        return (
            <span className="shrink-0 text-p-xs text-ink-gray-5">{_("in thread")}</span>
        )
    }
    if (!notification.is_direct_message) {
        return (
            <div className="flex min-w-0 items-center gap-1 text-p-xs text-ink-gray-5">
                {withElements(_("in {0}"), [
                    <span key="channel" className="flex min-w-0 items-center gap-1">
                        <span className="flex h-lh shrink-0 items-center">
                            <ChannelIcon type={notification.channel_type} className="size-3.5" />
                        </span>
                        <span className="truncate">{notification.channel_name}</span>
                    </span>,
                ])}
            </div>
        )
    }
    return null
}

/** The type badge on a notification avatar, in the bot badge's geometry: an @ for
 * a mention, a smile for a reaction. It owns the avatar's bottom-right corner, so
 * callers switch the presence and bot indicators off. */
const AvatarBadge = ({ icon: Icon, label, className }: { icon: LucideIcon; label: string; className?: string }) => (
    <span
        className={cn(
            "absolute -bottom-1 -end-1 flex size-4 items-center justify-center rounded-full border border-outline-gray-1 bg-surface-base",
            className,
        )}
        aria-label={label}
        role="img"
    >
        <Icon className="size-3 text-ink-gray-7" aria-hidden="true" />
    </span>
)

/** Swipe-to-mark-read (touch), toward the end of the line (right, or left in Arabic):
 * the same gesture language and feel as swipe-to-reply on message rows — same slop,
 * flick, edge guard and haptic.
 * Only UNREAD rows arm the gesture; read rows have nothing to mark. */
const SWIPE_READ_EDGE_GUARD_PX = 32
const SWIPE_READ_COMMIT_PX = 56
const SWIPE_READ_MAX_PX = 88
const SWIPE_READ_SLOP_PX = 12
const SWIPE_READ_FLICK_VELOCITY = 0.5 // px/ms toward the end of the line
const SWIPE_READ_FLICK_MIN_PX = 20
/** Suppress the click synthesized from the drag — it would OPEN the notification. */
const SWIPE_READ_CLICK_GUARD_MS = 300

const rowShellClasses = (isRead: boolean | number, isActive: boolean) => cn(
    "group flex w-full items-start gap-3 px-2 py-3 md:py-2 text-p-sm rounded transition-colors relative text-start select-none",
    "hover:bg-surface-gray-3 active:bg-surface-gray-3",
    isActive && "bg-surface-elevation-3 hover:bg-surface-elevation-3 active:bg-surface-elevation-3 shadow-sm"
)

/** Avatar + name + relative date + channel context line, with the body content
 * below. Same shape as `MessageSenderLayout` — header on top, `pt-1` wrapper
 * keeps the gap to content consistent (only here; continuation-style rows
 * never apply to notification rows so there's no branch). */
const NotificationRowLayout = ({
    isRead,
    isActive,
    leaving = false,
    onClick,
    onMarkRead,
    swipeDismisses = false,
    avatar,
    name,
    relativeDate,
    channelContext,
    children,
}: {
    isRead: boolean | number
    isActive: boolean
    /** Read and moved-on-from: play the exit (fade + slide + collapse), the
     *  list drops the row when the animation ends. */
    leaving?: boolean
    onClick: () => void
    /** Swipe-right target (touch). Only armed while the row is unread. */
    onMarkRead?: () => void
    /** This view REMOVES read rows (unread-only): a committed swipe carries the
     *  row off-screen instead of snapping back — it's about to leave anyway.
     *  Views that keep read rows snap back and just restyle. */
    swipeDismisses?: boolean
    avatar: React.ReactNode
    name: string
    relativeDate: string
    channelContext?: React.ReactNode
    children: React.ReactNode
}) => {
    const rowRef = useRef<HTMLDivElement>(null)
    const glyphRef = useRef<HTMLDivElement>(null)
    const swipeRef = useRef<{
        pointerId: number
        startX: number
        startY: number
        /** 1 left to right, -1 right to left: distances below are along the line. */
        sign: 1 | -1
        active: boolean
        velocity: number
        lastX: number
        lastTime: number
    } | null>(null)
    const suppressClickUntilRef = useRef(0)
    const direction = useDirection()

    const canSwipeRead = !isRead && !!onMarkRead

    const onPointerDown = (event: React.PointerEvent) => {
        if (!canSwipeRead || event.pointerType !== "touch") return
        // The screen edges belong to the iOS back-swipe gesture. It sits on the side of the
        // device's language, which can differ from Raven's, so both are kept clear.
        if (event.clientX <= SWIPE_READ_EDGE_GUARD_PX || event.clientX >= window.innerWidth - SWIPE_READ_EDGE_GUARD_PX) return
        swipeRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            sign: lineSign(direction),
            active: false,
            velocity: 0,
            lastX: event.clientX,
            lastTime: event.timeStamp,
        }
    }

    const onPointerMove = (event: React.PointerEvent) => {
        const swipe = swipeRef.current
        if (!swipe || swipe.pointerId !== event.pointerId) return
        const dx = (event.clientX - swipe.startX) * swipe.sign
        const dy = event.clientY - swipe.startY

        if (!swipe.active) {
            // Vertical-dominant or backward travel: it's a scroll, stand down.
            if (Math.abs(dy) > SWIPE_READ_SLOP_PX && Math.abs(dy) > Math.abs(dx)) {
                swipeRef.current = null
                return
            }
            if (dx < -SWIPE_READ_SLOP_PX) {
                swipeRef.current = null
                return
            }
            if (dx > SWIPE_READ_SLOP_PX && dx > Math.abs(dy)) {
                swipe.active = true
                    ; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
                if (rowRef.current) rowRef.current.style.transition = "none"
                if (glyphRef.current) glyphRef.current.style.transition = "none"
            }
        }

        if (swipe.active) {
            const dt = event.timeStamp - swipe.lastTime
            if (dt > 0) swipe.velocity = ((event.clientX - swipe.lastX) * swipe.sign) / dt
            swipe.lastX = event.clientX
            swipe.lastTime = event.timeStamp

            // Dismissing views follow the finger all the way across (the row is
            // being thrown out — a wall mid-drag reads as resistance). Views
            // that snap back keep the short cap: it's a hint gesture there.
            const offset = swipeDismisses
                ? Math.max(dx, 0)
                : Math.min(Math.max(dx, 0), SWIPE_READ_MAX_PX)
            if (rowRef.current) rowRef.current.style.transform = `translateX(${offset * swipe.sign}px)`
            if (glyphRef.current) glyphRef.current.style.opacity = String(Math.min(offset / SWIPE_READ_COMMIT_PX, 1))
        }
    }

    const onPointerEnd = (event: React.PointerEvent) => {
        const swipe = swipeRef.current
        if (!swipe || swipe.pointerId !== event.pointerId) return
        swipeRef.current = null
        if (!swipe.active) return

        suppressClickUntilRef.current = performance.now() + SWIPE_READ_CLICK_GUARD_MS

        // Commit on distance OR a flick toward the line's end (same rule as swipe-to-reply).
        const dx = (event.clientX - swipe.startX) * swipe.sign
        const commit =
            event.type !== "pointercancel" &&
            (dx >= SWIPE_READ_COMMIT_PX ||
                (swipe.velocity > SWIPE_READ_FLICK_VELOCITY && dx >= SWIPE_READ_FLICK_MIN_PX))

        const row = rowRef.current
        const glyph = glyphRef.current
        if (commit && swipeDismisses) {
            // The swipe finishes what it started: the row keeps travelling off
            // the end edge while the leave pipeline (expedited — no linger for
            // swipes) collapses the gap behind it. No snap-back, no cleanup:
            // the row is about to unmount.
            if (row) {
                row.style.transition = "transform 200ms ease-out, opacity 200ms ease-out"
                row.style.transform = `translateX(${((row.parentElement?.clientWidth ?? 400) + 32) * swipe.sign}px)`
                row.style.opacity = "0"
            }
        } else {
            // Snap the row back (animated), then drop the inline styles. Also
            // the commit path in views that KEEP read rows — the row stays,
            // restyled as read.
            if (row) {
                row.style.transition = "transform 150ms ease-out"
                row.style.transform = ""
                window.setTimeout(() => {
                    row.style.transition = ""
                }, 200)
            }
        }
        if (glyph) {
            glyph.style.transition = "opacity 150ms ease-out"
            glyph.style.opacity = "0"
        }

        if (commit) {
            hapticTick()
            onMarkRead?.()
        }
    }

    const onClickCapture = (event: React.MouseEvent) => {
        if (performance.now() > suppressClickUntilRef.current) return
        suppressClickUntilRef.current = 0
        event.preventDefault()
        event.stopPropagation()
    }

    // The row is a DIV with button semantics, not a real <button>: the body
    // renders rich message content that can contain interactive elements (a
    // code block's copy button, links), and a button inside a button is
    // invalid HTML. Clicks on those inner controls must also not open the
    // notification — they did their own job.
    const onRowClick = (event: React.MouseEvent) => {
        if ((event.target as HTMLElement).closest("button, a")) return
        onClick()
    }

    const onRowKeyDown = (event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget) return
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            onClick()
        }
    }

    return (
        <LeavingRow leaving={leaving}>
            <div
                role="button"
                tabIndex={0}
                onClick={onRowClick}
                onKeyDown={onRowKeyDown}
                onClickCapture={onClickCapture}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                // pan-y: the browser keeps vertical scrolling, horizontal drags stay
                // ours — without it the scroller claims the touch mid-swipe
                // (pointercancel) and the row snaps back for no visible reason.
                className={cn("relative block w-full cursor-pointer px-2 py-0.5", canSwipeRead && "[touch-action:pan-y]")}
            >
                {/* Mark-read glyph behind the row's left edge — fades in as the row
                slides right, full strength at the commit distance. */}
                {canSwipeRead && (
                    <div
                        ref={glyphRef}
                        aria-hidden
                        className="pointer-events-none absolute start-4 top-1/2 z-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-7 opacity-0"
                    >
                        <CheckCheck className="size-4" />
                    </div>
                )}
                <div ref={rowRef} className={rowShellClasses(isRead, isActive)}>
                    {avatar}
                    <div className="flex-1 min-w-0">
                        {/* items-baseline, not center: a long reactor list wraps the name
                            to two lines, and a centered date floated mid-row. */}
                        <div className="flex items-baseline gap-2">
                            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                <span className={cn("text-p-sm text-ink-gray-8", !isRead ? "font-semibold" : "font-medium")}>
                                    {name}
                                </span>
                                {/* Mobile: the channel context gets its OWN line (basis-full)
                                    instead of trailing wherever the name wrap left off. */}
                                {channelContext && <div className="min-w-0 max-md:basis-full">{channelContext}</div>}
                            </div>
                            {/* One group with the date: the dot's box has no text baseline
                                of its own, so it rides the date's — centered on that line. */}
                            <span className="flex shrink-0 items-center gap-2">
                                <span className="text-p-xs text-ink-gray-5">
                                    {relativeDate}
                                </span>
                                {!isRead && <UnreadDot className="text-p-xs" />}
                            </span>
                        </div>
                        <div className="pt-1.5">
                            {children}
                        </div>
                    </div>
                </div>
            </div>
        </LeavingRow>
    )
}

/** True when the HTML would paint something: any text after stripping tags, or
 * an embedded image/video (a custom-emoji-only message is all <img>). An image
 * message with no caption arrives as an empty <p> — truthy, renders nothing. */
export const hasRenderableContent = (html: string) =>
    /<(img|video)\b/i.test(html) || html.replace(/<[^>]*>/g, "").trim().length > 0

/** Body preview for a notification. Prefers the rich `text` (Tiptap HTML); when
 * that would render BLANK (media messages with no caption, text-less custom
 * types) falls back to the same teaser the DM list shows — 📷 Photo, 📎 file
 * name, 📊 poll question — built from `message_type` + plain `content`. */
const NotificationBody = ({ notification }: { notification: NotificationObject }) => {
    if (notification.text && hasRenderableContent(notification.text)) {
        return (
            // Links in a message whose sender removed its preview get no hover cards, as in the chat.
            <LinkPreviewsOff value={Boolean(notification.hide_link_preview)}>
                <RichTextRenderer html={notification.text} />
            </LinkPreviewsOff>
        )
    }
    const teaser = getMessageTeaser({ message_type: notification.message_type, content: notification.content })
    // Same reading tier as .tiptap: the rich branch overrides the quote
    // container's xs/gray styling, so the plain fallback must too, or a
    // "📷 Photo" teaser renders smaller and dimmer than text quotes.
    return <bdi className="text-p-lg md:text-p-base text-ink-gray-8">{teaser || _("Message")}</bdi>
}

/** Single-string template with a `{0}` placeholder for the emoji slot — keeps
 * the sentence atomic for translators (word order varies across languages),
 * then splices the emoji JSX (mix of <img> for custom + text for unicode) at
 * render time. */
const renderReactedSentence = (reactions: { reaction: string; is_custom: 0 | 1 }[]) => {
    const hasReactions = reactions.length > 0
    const template = hasReactions
        ? _("Reacted {0} to your message.")
        : _("Reacted to your message.")
    if (!hasReactions) return template
    const [before, after = ""] = template.split("{0}")
    return (
        <>
            {before}
            <span className="inline-flex items-center gap-0.5 align-middle">
                {reactions.map((r, i) => (
                    <Fragment key={i}>
                        {i > 0 && <span>,&nbsp;</span>}
                        {r.is_custom ? (
                            <img
                                src={fileSrc(r.reaction)}
                                alt=""
                                loading="lazy"
                                className="h-4 w-4 inline-block"
                            />
                        ) : (
                            <span className="text-base leading-none">{r.reaction}</span>
                        )}
                    </Fragment>
                ))}
            </span>
            {after}
        </>
    )
}

export const MentionItem = memo(({
    notification,
    sender,
    isActive,
    leaving,
    onSelect,
    onMarkRead,
    swipeDismisses,
}: {
    notification: NotificationObject
    sender?: UserData
    isActive: boolean
    /** Mid-exit from the unread view — renders collapsing (see NotificationRowLayout). */
    leaving?: boolean
    onSelect: (selection: SelectedNotification) => void
    /** Swipe-right on an unread row marks it read without opening it. */
    onMarkRead?: (messageID: string) => void
    /** See NotificationRowLayout — unread-only views dismiss on swipe. */
    swipeDismisses?: boolean
}) => {
    const handleClick = () => {
        onSelect({
            channelID: notification.channel_id,
            messageID: notification.message_id,
            isThread: !!notification.is_thread,
            isDirectMessage: !!notification.is_direct_message,
            peer: notification.is_direct_message ? sender : undefined,
        })
    }
    return (
        <NotificationRowLayout
            isRead={notification.is_read}
            isActive={isActive}
            leaving={leaving}
            onClick={handleClick}
            onMarkRead={onMarkRead ? () => onMarkRead(notification.message_id) : undefined}
            swipeDismisses={swipeDismisses}
            avatar={
                <div className="relative mt-0.5 flex shrink-0">
                    {sender ? (
                        <UserAvatar user={sender} size="md" showStatusIndicator={false} showBotIndicator={false} />
                    ) : (
                        // The sender is not in the users store. Keep the avatar's space.
                        <div className="flex size-8 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-5">
                            <UserRound className="size-4" aria-hidden="true" />
                        </div>
                    )}
                    <AvatarBadge icon={AtSign} label={_("Mention")} />
                </div>
            }
            name={sender?.full_name ?? getMessageAuthorId(notification, notification.owner)}
            relativeDate={formatRelativeDate(notification.creation)}
            channelContext={<ChannelContext notification={notification} />}
        >
            <div className="line-clamp-2 [&_.mention]:pointer-events-none">
                <NotificationBody notification={notification} />
            </div>
        </NotificationRowLayout>
    )
})

export const ReactionItem = memo(({
    notification,
    usersById,
    isActive,
    leaving,
    onSelect,
    onMarkRead,
    swipeDismisses,
}: {
    notification: NotificationObject
    usersById: Map<string, UserData>
    isActive: boolean
    /** Mid-exit from the unread view — renders collapsing (see NotificationRowLayout). */
    leaving?: boolean
    onSelect: (selection: SelectedNotification) => void
    /** Swipe-right on an unread row marks it read without opening it. */
    onMarkRead?: (messageID: string) => void
    /** See NotificationRowLayout — unread-only views dismiss on swipe. */
    swipeDismisses?: boolean
}) => {
    const reactors = notification.reactors ?? []
    const total = reactors.length
    // formatNameList uses 3 names when total<=3, else only 2.
    const namesNeeded = total <= 3 ? total : 2
    // O(1) Map lookups against the shared users snapshot — avoids a per-row
    // Dexie `useLiveQuery` subscription (would be N observers for N rows).
    const reactorsData = reactors.slice(0, namesNeeded).map((id) => usersById.get(id))

    const names = reactorsData.map((u, i) => u?.full_name ?? reactors[i])
    const reactorText = formatNameList(names, total)
    const displayReactions = (notification.reactions ?? []).slice(0, 5)

    const handleClick = () => {
        onSelect({
            channelID: notification.channel_id,
            messageID: notification.message_id,
            isDirectMessage: !!notification.is_direct_message,
            peer: notification.is_direct_message ? reactorsData[0] : undefined,
            isThread: !!notification.is_thread,
        })
    }

    return (
        <NotificationRowLayout
            isRead={notification.is_read}
            isActive={isActive}
            leaving={leaving}
            onClick={handleClick}
            onMarkRead={onMarkRead ? () => onMarkRead(notification.message_id) : undefined}
            swipeDismisses={swipeDismisses}
            avatar={
                <div className="relative mt-0.5 h-8 w-8 shrink-0">
                    {reactorsData[0] && (
                        <div className={cn("absolute", total > 1 ? "top-0 start-0 w-6 h-6" : "inset-0")}>
                            <UserAvatar user={reactorsData[0]} size={total > 1 ? "xs" : "md"} showStatusIndicator={false} showBotIndicator={false} />
                        </div>
                    )}
                    {reactorsData[1] && total > 1 && (
                        <div className="absolute bottom-0 end-0 w-5 h-5 ring-1 ring-surface-gray-1 rounded-full overflow-hidden">
                            <UserAvatar user={reactorsData[1]} size="xs" showStatusIndicator={false} showBotIndicator={false} />
                        </div>
                    )}
                    <AvatarBadge icon={SmilePlus} label={_("Reaction")} className={total > 1 ? "-bottom-2 -end-1.5" : undefined} />
                </div>
            }
            name={reactorText}
            relativeDate={formatRelativeDate(notification.creation)}
            channelContext={<ChannelContext notification={notification} />}
        >
            <p className="flex items-center gap-1.5 text-p-sm text-ink-gray-8">
                {renderReactedSentence(displayReactions)}
            </p>
            <div className="mt-2 border-s-2 border-outline-gray-2 ps-2 text-p-xs text-ink-gray-5 line-clamp-2 [&_p]:my-0 [&_.mention]:pointer-events-none">
                <NotificationBody notification={notification} />
            </div>
        </NotificationRowLayout>
    )
})
