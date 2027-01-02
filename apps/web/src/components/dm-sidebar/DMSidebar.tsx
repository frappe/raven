import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { NavLink, useMatch, useNavigate } from "react-router-dom"
import { useHotkeys } from "react-hotkeys-hook"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"
import { useLiveQuery } from "dexie-react-hooks"
import { useCreateDM } from "@hooks/useCreateDM"
import { Skeleton } from "@components/ui/skeleton"
import { Badge } from "@components/ui/badge"
import { LiveCallCount } from "@components/features/calls/LiveCallCount"
import { UserAvatar } from "@components/features/message/UserAvatar"
import { WorkFromHomeIcon } from "@components/common/WorkFromHomeBadge"
import { useUsersById } from "@hooks/useMessageRowLookups"
import { db, type UserData } from "@db"
import { cn } from "@lib/utils"
import { formatRelativeDate } from "@lib/date"
import { getMessageTeaser } from "@utils/messageUtils"
import { TeaserText } from "@components/common/TeaserText"
import { getUserDisplayName, isCurrentUser } from "@utils/userDisplay"
import { useChannelDraft } from "@components/features/ChatInput/draft"
import _ from "@lib/translate"
import type { DMChannelListItem } from "@raven/types/common/ChannelListItem"
import { useDMChannels } from "@stores/channels/useChannelList"
import { useChannelUnread } from "@stores/unread/useChannelUnread"
import { channelUnreadStore } from "@stores/unread/store"
import { usePrefetchChannel, setChannelListScrolling } from "@stores/messages/usePrefetchChannel"
import { useUserCookieData } from "@hooks/useUserCookieData"
import { MobileSearchButton } from "@components/features/header/QuickSearch/SearchButton"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@components/ui/empty"
import { BellOff, UsersRoundIcon } from "lucide-react"
import { ChannelRowActions } from "@components/common/ChannelRowActions"
import { useMediaQuery } from "usehooks-ts"
import { useLongPress } from "@hooks/useLongPress"

/** A DM channel joined to its resolved peer — what a sidebar row renders. */
type DMRowData = { dm: DMChannelListItem; peer: UserData }

type DMListContext = { showSuggestions: boolean; dmPeerIds: Set<string> }

/**
 * Defined at module level and passed via Virtuoso's `context` prop: an inline
 * `components={{ Footer: () => ... }}` creates a NEW component type every
 * render, so Virtuoso would unmount/remount the footer (re-running
 * ExtraUsersList's live query) on each sidebar render.
 */
const DMListFooter = ({ context }: { context?: DMListContext }) => (
    <>
        {context?.showSuggestions && <ExtraUsersList dmPeerIds={context.dmPeerIds} />}
        {/* Mobile: small breathing pad above the tab bar (the in-flow AppMobileFooter
            already reserves the bar + home-indicator space). Inside the footer because
            Virtuoso is its own scroller — wrapper padding would sit outside the scroll. */}
        <div className="h-2 md:h-0" aria-hidden="true" />
    </>
)

const dmListComponents = { Footer: DMListFooter }

export function DMSidebar() {

    const { dmChannels, isLoading } = useDMChannels()
    const usersById = useUsersById()

    // Reset scroll-suppression if we unmount mid-scroll (Virtuoso's isScrolling(false) wouldn't
    // fire), so prefetch isn't left globally suppressed.
    useEffect(() => () => setChannelListScrolling(false), [])

    /**
     * Join channels to peer users BEFORE the virtualizer. Virtuoso items must
     * never be zero-sized ("Zero-sized element" error), so a row component
     * can't resolve its user async and return null while loading — every item
     * handed to Virtuoso must be renderable. Filtering disabled/unresolvable
     * peers happens here for the same reason. One shared lookup Map also
     * replaces a per-row useUser subscription (see useMessageRowLookups).
     */
    const rows: DMRowData[] = useMemo(
        () =>
            dmChannels
                .flatMap((dm) => {
                    const peer = dm.peer_user_id ? usersById.get(dm.peer_user_id) : undefined
                    return peer && peer.enabled !== 0 ? [{ dm, peer }] : []
                })
                // Most recent conversation first; never-messaged DMs sink to the
                // bottom. last_message_timestamp is a fixed-width datetime, so a
                // string compare is chronological. Reorders live as the realtime
                // patch updates the timestamp (see useChannelListRealtime).
                .sort((a, b) => {
                    const ta = a.dm.last_message_timestamp ?? ""
                    const tb = b.dm.last_message_timestamp ?? ""
                    return ta < tb ? 1 : ta > tb ? -1 : 0
                }),
        [dmChannels, usersById]
    )

    const dmPeerIds = useMemo(
        () => new Set(dmChannels.map((d) => d.peer_user_id).filter(Boolean) as string[]),
        [dmChannels]
    )

    // The users table always contains at least the current user once Dexie
    // has hydrated — an empty map means we're still loading, not "no users"
    const usersReady = usersById.size > 0

    const navigate = useNavigate()
    const virtuosoRef = useRef<VirtuosoHandle>(null)
    // The sidebar mounts above the `:id` route, so useParams can't see the
    // channel; match the path instead (end: false keeps matching while a
    // thread drawer extends the URL)
    const routeMatch = useMatch({ path: "/dm-channel/:id", end: false })
    const currentChannelID = routeMatch?.params.id

    /** Option+Down = next DM, Option+Up = previous. With Shift, the nearest DM
     *  with UNREAD messages in that direction (the current one is skipped —
     *  it's being read). No candidate = no-op. */
    const goToAdjacentChannel = (direction: 1 | -1, unreadOnly = false) => {
        if (rows.length === 0) return
        const currentIndex = rows.findIndex((row) => row.dm.name === currentChannelID)
        // Walk outward from the neighbor (or in from the list's edge when
        // nothing is open yet), taking the first row that qualifies.
        let index = currentIndex === -1 ? (direction === 1 ? 0 : rows.length - 1) : currentIndex + direction
        while (index >= 0 && index < rows.length) {
            const target = rows[index].dm.name
            // Imperative store read — a keypress needs a snapshot, not a subscription.
            if (!unreadOnly || channelUnreadStore.getState(target).count > 0) {
                navigate(`/dm-channel/${encodeURIComponent(target)}`)
                virtuosoRef.current?.scrollIntoView({ index })
                return
            }
            index += direction
        }
    }

    // Alt/Option, NOT mod (the Slack/Discord convention): Cmd+Up/Down is core
    // macOS text editing (jump to start/end of the draft) and the composer is
    // always focused, so a mod binding stole it mid-typing. Works while
    // composing (form tags + Tiptap's contenteditable) — Option+arrows' native
    // paragraph jump is obscure enough to own unconditionally.
    const hotkeyOptions = { enableOnFormTags: true, enableOnContentEditable: true, preventDefault: true }
    useHotkeys("alt+down", () => goToAdjacentChannel(1), hotkeyOptions, [rows, currentChannelID])
    useHotkeys("alt+up", () => goToAdjacentChannel(-1), hotkeyOptions, [rows, currentChannelID])
    useHotkeys("alt+shift+down", () => goToAdjacentChannel(1, true), hotkeyOptions, [rows, currentChannelID])
    useHotkeys("alt+shift+up", () => goToAdjacentChannel(-1, true), hotkeyOptions, [rows, currentChannelID])

    return (
        // Full-height column with its own header — mirrors ChannelSidebar, so
        // both sidebars carry their heading and the content column's AppHeader
        // is gone. Mobile sits on the page surface; desktop on the menu bar.
        <nav className="flex h-full w-full flex-col bg-surface-base md:bg-surface-sidebar">
            {/* Border on mobile only (full-page list needs the separator);
                none on desktop where the heading sits cleanly in the column */}
            <div className="flex h-11 md:h-auto shrink-0 items-center justify-between gap-1 border-b md:border-b-0 px-2 py-2">
                <span className="md:text-base text-xl font-medium text-ink-gray-8 px-1 py-1">{_("Direct Messages")}</span>
                <span className="md:hidden">
                    <MobileSearchButton />
                </span>
            </div>

            {/* No horizontal padding here: it would sit OUTSIDE Virtuoso's
                scroller (which clips overflow-x: hidden), so the active row's
                shadow/rounded edge would be cut. The inset lives on each row
                instead (px-2 on the NavLink/button), giving the shadow room
                inside the clip boundary. */}
            <div className="flex min-h-0 flex-1">
                {isLoading || !usersReady ? (
                    <div className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto px-2">
                        <DMSidebarSkeleton />
                    </div>
                ) : rows.length === 0 ? (
                    // No virtualizer for an empty list: people to start a conversation with,
                    // or the empty state when there's no one to suggest.
                    <div className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto">
                        <ExtraUsersList
                            dmPeerIds={dmPeerIds}
                            whenNone={
                                <Empty>
                                    <EmptyMedia>
                                        <UsersRoundIcon />
                                    </EmptyMedia>
                                    <EmptyHeader>
                                        <EmptyTitle>{_("No conversations yet")}</EmptyTitle>
                                        <EmptyDescription>{_("Search for a user and start a conversation.")}</EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            }
                        />
                    </div>
                ) : (
                    <Virtuoso
                        ref={virtuosoRef}
                        className="flex-1 min-h-0"
                        style={{ height: "100%" }}
                        data={rows}
                        context={{ showSuggestions: rows.length < 5, dmPeerIds }}
                        isScrolling={setChannelListScrolling}
                        computeItemKey={(_index, row) => row.dm.name}
                        defaultItemHeight={64}
                        overscan={200}
                        components={dmListComponents}
                        itemContent={(_index, row) => <DMRow dmChannel={row.dm} peerUser={row.peer} />}
                    />
                )}
            </div>
        </nav>
    )
}


export function DMSidebarSkeleton({ count = 10 }: { count?: number }) {
    return (
        <>
            {Array.from({ length: count }).map((_, i) => (
                <div
                    key={i}
                    className="flex items-start gap-3 px-3 py-3 md:py-2"
                >
                    <Skeleton className="h-9 w-9 rounded-full shrink-0" />
                    <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex justify-between items-center gap-2">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-3 w-12 shrink-0" />
                        </div>
                        <Skeleton
                            className="h-3"
                            style={{ width: `${55 + (i % 3) * 15}%` }}
                        />
                    </div>
                </div>
            ))}
        </>
    )
}


interface DMRowProps {
    dmChannel: DMChannelListItem
    peerUser: UserData
}

// Memoized: the sidebar re-renders when ANY user changes (it needs the whole
// users map to filter disabled peers + sort), but the usersStore hands back
// reference-stable peer objects, so an unrelated user's change leaves this row's
// props identical and it bails. Only the changed user's row actually re-renders.
const DMRow = memo(function DMRow({ dmChannel, peerUser }: DMRowProps) {
    const { name: currentUser } = useUserCookieData()
    const { count: unread } = useChannelUnread(dmChannel.name)
    const prefetchHandlers = usePrefetchChannel(dmChannel.name, unread > 0)

    const displayName = getUserDisplayName(peerUser.full_name || peerUser.name, isCurrentUser(peerUser.name))
    const date = formatRelativeDate(dmChannel.last_message_timestamp)
    const lastMessage = getMessageTeaser(dmChannel.last_message_details, currentUser)
    // An unsent draft beats the last message as the preview (WhatsApp-style):
    // it's the thing you'd want to be reminded of when scanning the list.
    const draft = useChannelDraft(dmChannel.name)

    // Touch screens open the sheet by long-press, tablets in the wide layout included: they have no hover for the kebab.
    const touch = useMediaQuery("(pointer: coarse)")
    const [sheetOpen, setSheetOpen] = useState(false)
    const [menuOpen, setMenuOpen] = useState(false)
    const { handlers: longPress, consumeLongPress } = useLongPress(() => setSheetOpen(true))

    return <NavLink
        {...prefetchHandlers}
        {...(touch ? longPress : {})}
        // Both hooks need the leave: a spread would keep only one.
        onPointerLeave={() => {
            prefetchHandlers.onPointerLeave()
            if (touch) longPress.onPointerLeave()
        }}
        // The press that opened the sheet must not also open the conversation.
        onClick={(event) => { if (consumeLongPress()) event.preventDefault() }}
        to={`/dm-channel/${encodeURIComponent(dmChannel.name)}`}
        className="group/row block px-2 py-0.5"
    >
        {({ isActive }) => (
            <DMRowShell
                user={peerUser}
                channelID={dmChannel.name}
                name={displayName}
                date={date}
                lastMessage={draft || lastMessage}
                isDraft={Boolean(draft)}
                unread={unread}
                isActive={isActive}
                // Menu/sheet open pins the hover look — the pointer may leave the row
                // while its menu is up, and the highlight should hold until it closes.
                forceHover={menuOpen || sheetOpen}
                menuOpen={menuOpen}
                muted={dmChannel.muted === 1}
                actions={
                    <ChannelRowActions
                        channelID={dmChannel.name}
                        channelName={displayName}
                        isDM
                        sheetOpen={sheetOpen}
                        onSheetOpenChange={setSheetOpen}
                        onMenuOpenChange={setMenuOpen}
                    />
                }
            />
        )}
    </NavLink>
})


/** Up to five people with no DM yet, as rows that start one. `whenNone` shows once the query proves there's nobody. */
function ExtraUsersList({ dmPeerIds, whenNone = null }: { dmPeerIds: Set<string>; whenNone?: ReactNode }) {
    const { name: currentUser } = useUserCookieData()

    // Undefined until the first query result: nothing is shown meanwhile, so the empty state can't flash.
    const users = useLiveQuery(
        () =>
            db.users
                .where("enabled")
                .equals(1)
                .and((u) => u.name !== currentUser)
                .and((u) => u.type !== "Bot")
                .and((u) => !dmPeerIds.has(u.name))
                .limit(5)
                .toArray(),
        [currentUser, dmPeerIds]
    )

    if (users === undefined) return null
    if (users.length === 0) return whenNone

    return (
        <>
            {users.map((user) => (
                <ExtraUserRow key={user.name} user={user} />
            ))}
        </>
    )
}


function ExtraUserRow({ user }: { user: UserData }) {
    const { createDM, loading } = useCreateDM()

    return (
        <button
            type="button"
            onClick={() => createDM(user.name)}
            disabled={loading}
            className="flex w-full px-2 disabled:pointer-events-none disabled:opacity-50"
        >
            <DMRowShell
                user={user}
                name={user.full_name || user.name}
                isActive={false}
            />
        </button>
    )
}


interface DMRowShellProps {
    user: UserData
    /** Absent for someone without a DM yet. */
    channelID?: string
    name: string
    date?: string
    lastMessage?: string
    /** The preview line is an unsent draft — prefix it with a "Draft:" label. */
    isDraft?: boolean
    unread?: number
    isActive: boolean
    /** The row's ChannelRowActions (kebab + sheet), rendered in-flow in the badge slot. */
    actions?: ReactNode
    /** The kebab's dropdown is open — hide the muted marker so they don't stack. */
    menuOpen?: boolean
    /** Pin the hover look while the row's menu/sheet is open (pointer may have left). */
    forceHover?: boolean
    /** The conversation is muted: no badge, no bold name, and the bell-off marker shows. */
    muted?: boolean
}

function DMRowShell({
    user,
    channelID,
    name,
    date = "",
    lastMessage = "",
    isDraft = false,
    unread = 0,
    isActive,
    actions,
    menuOpen = false,
    forceHover = false,
    muted = false,
}: DMRowShellProps) {

    // The unread badge, the muted bell and the kebab share one slot at the end of the row.
    // On hover the badge and the bell give way to the kebab.
    const hiddenForKebab = cn("md:group-hover/row:hidden", menuOpen && "hidden")
    const trailing = <>
        {unread > 0 && !muted && (
            <Badge size="sm" variant="subtle" theme="gray" className={hiddenForKebab}>
                {unread > 9 ? "9+" : unread}
            </Badge>
        )}
        {/* Shown on a muted conversation. Stronger on the open row, whose background is lighter. */}
        {muted && (
            <BellOff className={cn("size-6 shrink-0 p-1 -my-1 -me-[5px]", isActive ? "text-ink-gray-5" : "text-ink-gray-3", hiddenForKebab)} />
        )}
        {actions}
    </>
    // A conversation with no messages has only the name line. The slot moves up to it,
    // so the kebab does not open a second line and make the row taller.
    const hasPreviewLine = Boolean(lastMessage) || unread > 0

    return (
        <div
            className={cn(
                "flex w-full items-center gap-3 px-2 py-2 md:py-2 text-sm rounded transition-colors relative text-start",
                "select-none",
                "hover:bg-surface-gray-3 active:bg-surface-gray-3",
                forceHover && "bg-surface-gray-3",
                isActive && "bg-surface-elevation-3 hover:bg-surface-elevation-3 active:bg-surface-elevation-3 shadow-sm"
            )}
        >
            <div className="flex items-center justify-center">
                <UserAvatar
                    user={user}
                    size="md"
                    showStatusIndicator
                    showBotIndicator
                />
            </div>
            <div className="flex-1 min-w-0">
                <div className={cn("flex justify-between items-center gap-2", hasPreviewLine && "mb-0.5")}>
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span
                            className={cn(
                                // leading-snug: the type scale's 1.15 line-height is too tight to
                                // contain descenders (g/y/p) once `truncate` clips overflow — Safari
                                // cuts them on some DPIs. A looser single-line height fixes it.
                                "truncate text-lg md:text-sm leading-snug text-ink-gray-8",
                                unread > 0 && !muted ? "font-semibold" : "font-normal"
                            )}
                        >
                            {name}
                        </span>
                        <WorkFromHomeIcon userID={user.name} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        {channelID && <LiveCallCount channelID={channelID} />}
                        {date && (
                            <span className="text-sm md:text-2xs text-ink-gray-4">
                                {date}
                            </span>
                        )}
                        {!hasPreviewLine && trailing}
                    </div>
                </div>
                {hasPreviewLine && <div className="flex items-center justify-end gap-2">
                    {lastMessage && <div
                        className={cn(
                            // truncate, NOT line-clamp-1: line-clamp truncates per WORD —
                            // a teaser that starts with a long URL is one unbreakable token
                            // wider than the row, so the clamp dropped the entire word and
                            // rendered a bare "…". text-overflow truncates per CHARACTER,
                            // which is what a one-line preview wants.
                            // leading-snug: the tight 1.15 line-height clips descenders
                            // (g/y/p) once overflow is hidden — Safari cuts them.
                            "truncate text-base md:text-xs leading-snug flex-1 min-w-0",
                            unread > 0 && !muted
                                ? "font-medium text-ink-gray-8"
                                : "text-ink-gray-4"
                        )}
                    >
                        {isDraft && <span className="font-medium text-ink-gray-6">{_("Draft")}: </span>}
                        <TeaserText text={lastMessage} />
                    </div>}
                    {trailing}
                </div>}
            </div>
        </div>
    )
}
