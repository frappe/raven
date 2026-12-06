import { fileSrc } from "@hooks/useFileSrc"
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuGroup,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from "@components/ui/context-menu"
import { Button } from "@components/ui/button"
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@components/ui/drawer"
import { channelMessagesStore } from "@stores/messages/store"
import { selectCurrentMessage } from "@stores/messages/selectors"
import { messageActionTargetAtom, messagePressTargetAtom, replyToMessageAtom } from "@utils/channelAtoms"
import { useIsMobile } from "@hooks/use-mobile"
import { cn } from "@lib/utils"
import _ from "@lib/translate"
import { useDirection } from "@components/ui/direction"
import { lineSign } from "@lib/locale"
import { MessageAction, useMessageActions } from "./useMessageActions"
import { MessageHoverToolbar } from "./MessageHoverToolbar"
import { ReactionPickerPanel } from "./ReactionPicker"
import { useToggleReaction } from "./useToggleReaction"
import { hapticTick } from "@utils/haptics"
import { focusComposer } from "@components/features/ChatInput/composerFocus"
import { ChevronLeft, ChevronRight, Reply, SmilePlus } from "lucide-react"
import type { Message } from "@raven/types/common/Message"
import { DoubleTapReactionAtom, QuickEmojisAtom } from "@utils/preferences"

/** Left-Right mode: gap between the hover toolbar and the row's top and side edges. */
const LEFT_RIGHT_TOOLBAR_INSET = 8

/** Two taps on the same message within this window open the quick-action toolbar. */
const DOUBLE_TAP_MS = 300

/** Hold this long (without drifting/lifting) to open the mobile action sheet. */
const LONG_PRESS_MS = 450
/** Finger drift beyond this cancels the long-press — it's a scroll, not a hold. */
const LONG_PRESS_SLOP_PX = 10
/** How long a touch must rest before the pressed message highlights — the "I'm
 *  holding THIS one" feedback, well before the sheet opens at LONG_PRESS_MS.
 *  The delay keeps scroll flicks and quick taps from flashing rows (same idea
 *  as iOS's delayed touch highlighting). */
const PRESS_HIGHLIGHT_MS = 150

/** Touches starting this close to EITHER screen edge are never reply-swipes — that
 *  zone belongs to the iOS back-swipe gesture (on the side of the device's language,
 *  which can differ from Raven's, so both sides are kept clear), and message rows are full-bleed on
 *  mobile, so without it a back-swipe that begins over a message turns into an
 *  accidental reply drag (and going back gets frustratingly hard). */
const SWIPE_REPLY_EDGE_GUARD_PX = 32

/** Swipe-to-reply (mobile): travel toward the end of the line (right, or left in Arabic)
 *  that commits the reply on release. */
const SWIPE_REPLY_COMMIT_PX = 48
/** The row follows the finger only up to this cap. */
const SWIPE_REPLY_MAX_PX = 88
/** Travel before a touch commits to a direction (reply-swipe vs scroll vs tap). */
const SWIPE_REPLY_SLOP_PX = 12
/**
 * A FLICK — short but fast — also commits. Without this, only long deliberate
 * drags trigger and the gesture feels unresponsive: a natural quick swipe
 * lifts the finger well before the distance threshold.
 */
const SWIPE_REPLY_FLICK_VELOCITY = 0.5 // px/ms rightward
const SWIPE_REPLY_FLICK_MIN_PX = 20


/**
 * Selections this soon after the menu opened are the tail of the opening
 * gesture: the menu mounts under the cursor, and releasing a slow right-click
 * lands on the first item, "selecting" it. Ignore them.
 */
const OPEN_GESTURE_GUARD_MS = 200

/**
 * One action surface for the whole stream, via event delegation on
 * `data-message-id`. Desktop: hover shows the quick-action toolbar,
 * right-click opens the context menu. Mobile: long-press opens the bottom
 * sheet (quick reactions + full picker + actions), double tap quick-reacts 👍
 * — the hover toolbar is desktop-only. The targeted message is held in
 * `messageActionTargetAtom` so the stream can highlight it while a menu is
 * open.
 *
 * Messages themselves carry no menu machinery — this replaces a Radix
 * ContextMenu instance per message with a single one per stream.
 */
export const MessageActionMenu = ({
    channelID,
    canInteract = true,
    children,
}: {
    channelID: string
    /** From the host's composer gate: membership (incl. THREAD membership) +
     *  not-archived. Gates reply/create-thread/pin and the swipe-to-reply gesture. */
    canInteract?: boolean
    children: React.ReactNode
}) => {
    const isMobile = useIsMobile()
    const [target, setTarget] = useAtom(messageActionTargetAtom)
    /**
     * The target atom is cleared by several close paths (menu close, toolbar
     * dropdown close), and a clear can race a fresh right-click's set —
     * leaving Radix open over a null target, i.e. an empty menu. Rendering
     * from the last non-null target makes the content immune to that race;
     * the live atom still drives the highlight and open/close.
     */
    const lastTargetRef = useRef<Message | null>(null)
    if (target) lastTargetRef.current = target
    const menuMessage = target ?? lastTargetRef.current
    const { groups: actionGroups } = useMessageActions(menuMessage, { canInteract })
    const lastTapRef = useRef({ messageID: "", time: 0 })
    const menuOpenedAtRef = useRef(0)
    const wrapperRef = useRef<HTMLDivElement>(null)
    /** Hovered message + its toolbar position (top; one of left/right anchors
     *  it); null hides the toolbar. */
    const [hovered, setHovered] = useState<{ message: Message; top: number; left?: number; right?: number } | null>(null)
    const direction = useDirection()
    /** While the toolbar's ellipsis menu is open, hover-clearing is suspended. */
    const toolbarMenuOpenRef = useRef(false)

    /**
     * The message actually under the pointer, WITHOUT resolving its batch. Deliberately
     * cheap — a DOM lookup and a Map hit — because the hover path calls this on every
     * mouseover, and mouseover bubbles: it re-fires as the pointer crosses each child
     * element inside one message.
     */
    const hitFromEvent = (event: React.MouseEvent): { message: Message; element: HTMLElement } | null => {
        const element = (event.target as HTMLElement).closest?.("[data-message-id]") as HTMLElement | null
        const messageID = element?.getAttribute("data-message-id")
        if (!element || !messageID) return null
        const message = channelMessagesStore.getState(channelID).byId.get(messageID)
        if (!message) return null
        return { message, element }
    }

    /**
     * What the toolbar keys on: every member of a batch shows the SAME toolbar, so the
     * batch is the identity, not the individual tile. Cheap to compute from a raw hit,
     * and equal for the resolved (batch-last) message too — which is what lets the hover
     * handler compare before paying for batch resolution.
     */
    const hoverKeyOf = (message: Message) => message.message_batch_id || message.name

    const blockFromEvent = (event: React.MouseEvent): { message: Message; element: HTMLElement } | null => {
        const hit = hitFromEvent(event)
        if (!hit) return null
        const { message, element } = hit
        // A batch acts as one logical message: target its LAST (newest) member — where
        // the reply linkage already lives — regardless of which tile was hit, and anchor
        // the toolbar to the whole batch row so it doesn't jump between album tiles.
        if (message.message_batch_id) {
            const members = channelMessagesStore.batchMembers(channelID, message.message_batch_id)
            const target = members[members.length - 1] ?? message
            const root = (element.closest("[data-batch-root]") as HTMLElement | null) ?? element
            return { message: target, element: root }
        }
        return { message, element }
    }

    const messageFromEvent = (event: React.MouseEvent): Message | null => blockFromEvent(event)?.message ?? null

    const showToolbarFor = (message: Message, element: HTMLElement) => {
        if (!wrapperRef.current) return
        const wrapperRect = wrapperRef.current.getBoundingClientRect()
        // Resolve the ROW SHELL — `element` can be an inner node (image tile)
        // or an outer wrapper (batch root).
        const row =
            (element.closest("[data-message-row]") as HTMLElement | null) ??
            (element.querySelector("[data-message-row]") as HTMLElement | null) ??
            element
        // The row says how it's aligned (data-message-row, set by MessageRow) —
        // no class sniffing. Rows are full width in every mode, and the toolbar
        // sits in the corner OPPOSITE the message's side:
        //  - "own" content hugs the right → toolbar top-LEFT.
        //  - everyone else's hugs the left → toolbar top-RIGHT, which is the
        //    same corner Simple mode has always used.
        // Simple mode floats it 24px above the row. The lower half overlaps the
        // row, so the pointer reaches the toolbar without leaving the row.
        // Left-Right mode keeps it inside the row, with the same small margin
        // from the row's top and side edges. Rising above the row put it over
        // the previous row's thread pill, which sits in that same corner when
        // the two rows come from opposite sides. In a pane 768px or wider the
        // row keeps a 300px gutter free on that side (see MessageRow), so the
        // toolbar never covers the bubble either. The floors keep it off the
        // stream's own edges.
        const rect = row.getBoundingClientRect()
        const mode = row.getAttribute("data-message-row")
        const isSimple = mode === "simple"
        const inset = isSimple ? 16 : LEFT_RIGHT_TOOLBAR_INSET
        const rise = isSimple ? 24 : -LEFT_RIGHT_TOOLBAR_INSET
        const top = Math.max(rect.top - wrapperRect.top - rise, inset)
        // The corners above are for left to right. Right to left mirrors the rows, so the
        // toolbar swaps sides too.
        const onLeft = (mode === "own") !== (direction === "rtl")
        if (onLeft) {
            setHovered({
                message,
                top,
                left: Math.max(rect.left - wrapperRect.left + inset, inset),
            })
            return
        }
        setHovered({
            message,
            top,
            right: Math.max(wrapperRect.right - rect.right + inset, inset),
        })
    }

    /** Desktop: tracks which message the pointer is over and positions the floating toolbar. */
    const onMouseOver = (event: React.MouseEvent) => {
        if (isMobile || toolbarMenuOpenRef.current) return
        const hit = hitFromEvent(event)
        if (!hit) return
        // Bail on the CHEAP identity before resolving the batch. Batch resolution scans the
        // channel's whole loaded window, and this handler fires many times per message
        // (mouseover bubbles), so doing it first re-scanned on every child-element crossing
        // only to discard the result at this very check.
        if (hovered && hoverKeyOf(hit.message) === hoverKeyOf(hovered.message)) return
        const block = blockFromEvent(event)
        if (!block) return
        showToolbarFor(block.message, block.element)
    }

    const onMouseLeave = () => {
        if (!toolbarMenuOpenRef.current) setHovered(null)
    }

    /** Positions go stale when the content scrolls under the pointer — hide until the next hover. */
    const onScrollCapture = () => {
        if (!toolbarMenuOpenRef.current) setHovered(null)
    }

    const onToolbarMenuOpenChange = (open: boolean) => {
        toolbarMenuOpenRef.current = open
        if (!open) setHovered(null)
    }

    /**
     * Mobile long-press → bottom sheet, via pointer events. Android fires
     * `contextmenu` for touch long-press (handled below), but iOS NEVER does —
     * so the sheet needs a real detector: pointer down starts a timer; drifting
     * past the slop (scrolling) or lifting cancels it. When it fires, the
     * click that follows finger-lift is swallowed (capture phase) so it can't
     * follow a link or re-toggle the toolbar under the sheet.
     */
    const longPressRef = useRef<{ timer: number; highlightTimer: number; x: number; y: number } | null>(null)
    /** Drives the pressed-message highlight in the stream (see PRESS_HIGHLIGHT_MS). */
    const setPressTarget = useSetAtom(messagePressTargetAtom)
    /**
     * Suppress clicks only within a short window after the long-press fires —
     * NOT a one-shot flag: iOS often produces NO click at all after a long
     * hold, and a latched flag would then eat the next unrelated tap (e.g.
     * tapping a reaction pill right after the sheet closes).
     */
    const suppressClicksUntilRef = useRef(0)

    const cancelLongPress = () => {
        // Lift or drift: the press is over — the highlight goes with it.
        setPressTarget(null)
        if (!longPressRef.current) return
        window.clearTimeout(longPressRef.current.timer)
        window.clearTimeout(longPressRef.current.highlightTimer)
        longPressRef.current = null
    }

    /**
     * Swipe-to-reply (WhatsApp-style): a rightward, horizontal-dominant drag on
     * a message row slides the row with the finger (capped), reveals a reply
     * glyph behind it, and sets the composer's reply target when released past
     * the commit distance. All row/indicator motion is direct style writes —
     * no React state per move. Vertical-dominant travel stands down instantly
     * (that's a scroll), which also aligns with WebKit's own gesture
     * arbitration, so the browser rarely steals the touch mid-swipe.
     */
    const setReplyTo = useSetAtom(replyToMessageAtom(channelID))
    const swipeReplyRef = useRef<{
        pointerId: number
        startX: number
        startY: number
        /** 1 left to right, -1 right to left: distances below are along the line. */
        sign: 1 | -1
        element: HTMLElement
        message: Message
        active: boolean
        /** Past the commit distance right now (drives the one mid-drag haptic). */
        crossed: boolean
        /** px/ms toward the end of the line across the last move — the flick signal. */
        velocity: number
        lastX: number
        lastTime: number
    } | null>(null)
    const replyGlyphRef = useRef<HTMLDivElement>(null)

    // Once a reply-swipe is ACTIVE, the browser must not reclaim the touch for
    // vertical scrolling — that fires pointercancel mid-gesture and snaps the
    // row back for no visible reason (the "flaky" feel). preventDefault on
    // touchmove is what blocks the reclaim, and it needs a NATIVE non-passive
    // listener: React registers its root touch listeners as passive.
    useEffect(() => {
        const el = wrapperRef.current
        if (!el) return
        const onTouchMove = (event: TouchEvent) => {
            if (swipeReplyRef.current?.active) event.preventDefault()
        }
        el.addEventListener("touchmove", onTouchMove, { passive: false })
        return () => el.removeEventListener("touchmove", onTouchMove)
    }, [])

    /**
     * Swipes starting inside horizontally scrollable content (code blocks,
     * image carousels, tables) belong to that content. The overflow-x check
     * keeps truncated spans (scrollWidth > clientWidth, but overflow hidden)
     * from being false positives.
     */
    const startsInHorizontalScroller = (start: HTMLElement, stopAt: HTMLElement): boolean => {
        let node: HTMLElement | null = start
        while (node && node !== stopAt) {
            if (node.scrollWidth > node.clientWidth + 1) {
                const overflowX = getComputedStyle(node).overflowX
                if (overflowX === "auto" || overflowX === "scroll") return true
            }
            node = node.parentElement
        }
        return false
    }

    const endSwipeReply = (event: React.PointerEvent) => {
        const swipe = swipeReplyRef.current
        if (!swipe || swipe.pointerId !== event.pointerId) return
        swipeReplyRef.current = null
        if (!swipe.active) return

        // Snap the row back (animated), then clear the inline styles.
        const row = swipe.element
        row.style.transition = "transform 150ms ease-out"
        row.style.transform = ""
        window.setTimeout(() => {
            row.style.transition = ""
        }, 200)

        const glyph = replyGlyphRef.current
        if (glyph) {
            glyph.style.transition = "opacity 150ms ease-out"
            glyph.style.opacity = "0"
        }

        // The click synthesized from this drag must not tap a link/button.
        suppressClicksUntilRef.current = performance.now() + OPEN_GESTURE_GUARD_MS

        // Decide from the FINAL travel (the crossed flag can lag coalesced moves
        // on a fast swipe) — commit on distance OR a flick toward the line's end.
        const dx = (event.clientX - swipe.startX) * swipe.sign
        const commit =
            event.type !== "pointercancel" &&
            (dx >= SWIPE_REPLY_COMMIT_PX ||
                (swipe.velocity > SWIPE_REPLY_FLICK_VELOCITY && dx >= SWIPE_REPLY_FLICK_MIN_PX))
        if (commit) {
            // Flick commits skip the mid-drag crossing — still give the tick.
            if (!swipe.crossed) hapticTick()
            setReplyTo(swipe.message)
            // Synchronously, inside the pointerup gesture — iOS only raises the
            // keyboard for focus() calls made within a user gesture.
            focusComposer(channelID)
        }
    }

    const onPointerDown = (event: React.PointerEvent) => {
        if (!isMobile || event.pointerType !== "touch") return
        // Inside the inline editor nothing arms — no long-press, no press
        // highlight, no swipe-to-reply (see inInlineEditor).
        if (inInlineEditor(event.target)) return
        // A fresh touch means any prior long-press suppression is stale.
        suppressClicksUntilRef.current = 0
        const block = blockFromEvent(event)
        if (!block) return
        cancelLongPress()
        const timer = window.setTimeout(() => {
            longPressRef.current = null
            suppressClicksUntilRef.current = performance.now() + OPEN_GESTURE_GUARD_MS
            // The sheet's own target highlight takes over from the press highlight.
            setPressTarget(null)
            setTarget(block.message)
            menuOpenedAtRef.current = performance.now()
            hapticTick()
        }, LONG_PRESS_MS)
        // Highlight the pressed message once the touch has clearly settled — the
        // held-down feedback that says which message the (potential) long-press is on.
        const highlightTimer = window.setTimeout(() => {
            setPressTarget(block.message.name)
        }, PRESS_HIGHLIGHT_MS)
        longPressRef.current = { timer, highlightTimer, x: event.clientX, y: event.clientY }

        // Arm swipe-to-reply for the same touch (activation happens in move) — unless
        // the user can't reply here (canInteract: non-member or archived, from the
        // composer gate), it starts in an edge back-gesture zone, or it starts
        // inside horizontally scrollable content (code blocks, carousels), which
        // owns its own swipes.
        if (
            canInteract &&
            event.clientX > SWIPE_REPLY_EDGE_GUARD_PX &&
            event.clientX < window.innerWidth - SWIPE_REPLY_EDGE_GUARD_PX &&
            !startsInHorizontalScroller(event.target as HTMLElement, block.element)
        ) {
            swipeReplyRef.current = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                sign: lineSign(direction),
                element: block.element,
                message: block.message,
                active: false,
                crossed: false,
                velocity: 0,
                lastX: event.clientX,
                lastTime: event.timeStamp,
            }
        }
    }

    const onPointerMove = (event: React.PointerEvent) => {
        const press = longPressRef.current
        if (press && (Math.abs(event.clientX - press.x) > LONG_PRESS_SLOP_PX || Math.abs(event.clientY - press.y) > LONG_PRESS_SLOP_PX)) {
            cancelLongPress()
        }

        const swipe = swipeReplyRef.current
        if (!swipe || swipe.pointerId !== event.pointerId) return
        const dx = (event.clientX - swipe.startX) * swipe.sign
        const dy = event.clientY - swipe.startY

        if (!swipe.active) {
            // Vertical-dominant or backward-dominant travel: not a reply swipe.
            if (Math.abs(dy) > SWIPE_REPLY_SLOP_PX && Math.abs(dy) > Math.abs(dx)) {
                swipeReplyRef.current = null
                return
            }
            if (dx < -SWIPE_REPLY_SLOP_PX) {
                swipeReplyRef.current = null
                return
            }
            if (dx > SWIPE_REPLY_SLOP_PX && dx > Math.abs(dy)) {
                swipe.active = true
                cancelLongPress()
                // Guarantee delivery even if the finger wanders off the row (the
                // post-gesture click this retargets is already suppressed).
                wrapperRef.current?.setPointerCapture(event.pointerId)
                swipe.element.style.transition = "none"
                // Park the reply glyph at the row's starting edge, vertically centred:
                // the left, or the right in Arabic. The glyph is 32px wide.
                const glyph = replyGlyphRef.current
                if (glyph) {
                    const rect = swipe.element.getBoundingClientRect()
                    glyph.style.transition = "none"
                    glyph.style.top = `${rect.top + rect.height / 2 - 16}px`
                    glyph.style.left = `${swipe.sign === 1 ? rect.left + 8 : rect.right - 8 - 32}px`
                }
            }
        }

        if (swipe.active) {
            const dt = event.timeStamp - swipe.lastTime
            if (dt > 0) swipe.velocity = ((event.clientX - swipe.lastX) * swipe.sign) / dt
            swipe.lastX = event.clientX
            swipe.lastTime = event.timeStamp

            const offset = Math.min(Math.max(dx, 0), SWIPE_REPLY_MAX_PX)
            swipe.element.style.transform = `translateX(${offset * swipe.sign}px)`
            const glyph = replyGlyphRef.current
            if (glyph) glyph.style.opacity = String(Math.min(offset / SWIPE_REPLY_COMMIT_PX, 1))
            const crossed = offset >= SWIPE_REPLY_COMMIT_PX
            // One haptic per crossing; dragging back re-arms it.
            if (crossed && !swipe.crossed) hapticTick()
            swipe.crossed = crossed
        }
    }

    const onPointerEnd = (event: React.PointerEvent) => {
        cancelLongPress()
        endSwipeReply(event)
    }

    const onClickCapture = (event: React.MouseEvent) => {
        if (performance.now() > suppressClicksUntilRef.current) return
        suppressClicksUntilRef.current = 0
        event.preventDefault()
        event.stopPropagation()
    }

    /** Touch/click landed inside the INLINE EDIT COMPOSER: every message gesture
     *  must stand down there. Long-press belongs to the OS text tools (paste,
     *  select), double-tap to word selection, right-click to the native menu —
     *  hijacking any of them makes editing feel broken. */
    const inInlineEditor = (target: EventTarget | null) =>
        !!(target as HTMLElement | null)?.closest?.("[data-raven-editor]")

    /** Right-click inside the inline editor must reach the BROWSER — paste and
     *  the selection actions live in the native menu. A plain early-return in
     *  the bubble handler below is NOT enough: Radix's trigger listener is
     *  composed onto the same element and opens the custom menu unless the
     *  event is defaultPrevented — but preventDefault would suppress the
     *  native menu too. Capture-phase stopPropagation is the one move that
     *  starves both bubble listeners while leaving the browser default alone. */
    const onContextMenuCapture = (event: React.MouseEvent) => {
        if (inInlineEditor(event.target)) event.stopPropagation()
    }

    /** Right-click (desktop) and long-press (Android fires contextmenu for it; iOS path above). */
    const onContextMenu = (event: React.MouseEvent) => {
        const message = messageFromEvent(event)
        if (!message) {
            // Empty areas/date separators: no menu. preventDefault also tells the
            // Radix trigger (which respects defaultPrevented) not to open.
            event.preventDefault()
            return
        }
        setTarget(message)
        menuOpenedAtRef.current = performance.now()
        // Mobile long-press: the bottom sheet opens via the target atom instead of Radix
        if (isMobile) {
            setHovered(null)
            event.preventDefault()
        }
    }

    /**
     * Runs an action — unless this "selection" is the release of the right-click that opened
     * the menu. That happens when the menu opens near the viewport bottom: Radix shifts it up
     * to fit, landing an item under the cursor, so the opening pointer-up fires onSelect on it.
     * preventDefault keeps Radix from closing the menu on that phantom select (without it the
     * menu would flash open and dismiss instantly); we just swallow the event.
     */
    const selectAction = (action: MessageAction, event: Event) => {
        if (performance.now() - menuOpenedAtRef.current < OPEN_GESTURE_GUARD_MS) {
            event.preventDefault()
            return
        }
        action.onSelect?.()
    }

    /**
     * Mobile: double tap on a message quick-reacts (Instagram-style) — the
     * toolbar is desktop-only now. The emoji is the user's choice
     * (DoubleTapReactionAtom, set in the profile's Preferences drawer; 👍 by
     * default), which can be a custom emoji (src + id) too.
     */
    const toggleReaction = useToggleReaction()
    const doubleTapReaction = useAtomValue(DoubleTapReactionAtom)
    const onClick = (event: React.MouseEvent) => {
        if (!isMobile) return
        const element = event.target as HTMLElement
        // A first tap on an interactive element already did something — don't
        // let a quick second tap also fire the reaction. The inline editor is
        // contenteditable (no input/textarea to match): double-tap there is
        // word selection, not a reaction.
        if (inInlineEditor(element)) return
        if (element.closest("a, button, [role='button'], input, textarea")) return
        const block = blockFromEvent(event)
        if (!block) return
        const last = lastTapRef.current
        lastTapRef.current = { messageID: block.message.name, time: event.timeStamp }
        if (last.messageID === block.message.name && event.timeStamp - last.time < DOUBLE_TAP_MS) {
            lastTapRef.current = { messageID: "", time: 0 }
            if (doubleTapReaction.src) toggleReaction(block.message, doubleTapReaction.src, true, doubleTapReaction.id)
            else toggleReaction(block.message, doubleTapReaction.native ?? doubleTapReaction.id)
            hapticTick()
        }
    }

    /** Sheet views: action list, emoji picker, or a pushed sub-view for any
     *  `children`-bearing action — the string form is that parent action's id. */
    const [sheetView, setSheetView] = useState<"actions" | "picker" | (string & {})>("actions")
    // Closing ONLY dismisses the sheet — the view it was showing stays until the next open.
    // Resetting on the way out (directly, or off vaul's onAnimationEnd, which fires before
    // the sheet has finished sliding down) swaps the panel back to the action list
    // mid-animation, flashing the actions as the sheet leaves.
    const closeSheet = () => setTarget(null)
    // So the reset happens on the way IN instead: every long-press starts at the action
    // list. Keyed on the target's id — closing nulls it, so re-opening the SAME message
    // still re-runs this.
    useEffect(() => {
        if (!target) return
        setSheetView("actions")
    }, [target?.name])


    const quickEmojis = useAtomValue(QuickEmojisAtom)

    return (
        <ContextMenu onOpenChange={(open) => !open && setTarget(null)}>
            <ContextMenuTrigger asChild disabled={isMobile}>
                {/* touch-action keeps double-tap from triggering browser zoom. Touch
                    text-selection is disabled GLOBALLY (index.css @media pointer:coarse)
                    — a select-none scoped to just this subtree makes iOS long-press
                    select everything OUTSIDE it instead. */}
                <div
                    ref={wrapperRef}
                    className="relative flex min-h-0 min-w-0 flex-1 flex-col [touch-action:manipulation]"
                    onContextMenuCapture={onContextMenuCapture}
                    onContextMenu={onContextMenu}
                    onClick={onClick}
                    onClickCapture={onClickCapture}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerEnd}
                    onPointerCancel={onPointerEnd}
                    onMouseOver={onMouseOver}
                    onMouseLeave={onMouseLeave}
                    onScrollCapture={onScrollCapture}
                >
                    {children}
                    {/* Swipe-to-reply glyph: ONE element for the whole stream, parked at
                        the dragged row's left edge and driven by direct style writes
                        (opacity tracks the drag; fixed positioning is safe — an active
                        horizontal swipe means the stream isn't scrolling). */}
                    <div
                        ref={replyGlyphRef}
                        aria-hidden
                        className="pointer-events-none fixed z-40 flex size-8 items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-7 opacity-0"
                    >
                        <Reply className="size-4" />
                    </div>
                    {/* Desktop-only: hovered is only ever set from mouseover */}
                    {hovered && (
                        <CurrentMessageHoverToolbar
                            channelID={channelID}
                            message={hovered.message}
                            top={hovered.top}
                            left={hovered.left}
                            right={hovered.right}
                            canInteract={canInteract}
                            onMenuOpenChange={onToolbarMenuOpenChange}
                        />
                    )}
                </div>
            </ContextMenuTrigger>

            {/* Keyed by target so right-clicking a DIFFERENT message while the menu is open
                remounts the content — Radix only re-anchors to the pointer on the closed→open
                transition, so without this the menu would stay put over the old message.
                collisionPadding keeps it off the viewport edge. */}
            <ContextMenuContent key={menuMessage?.name} className="w-56" collisionPadding={8}>
                {actionGroups.map((group, index) => (
                    <Fragment key={index}>
                        {index > 0 && <ContextMenuSeparator />}
                        <ContextMenuGroup>
                            {group.map((action) =>
                                action.children ? (
                                    // Nested ACTION ROWS (custom actions).
                                    <ContextMenuSub key={action.id}>
                                        <ContextMenuSubTrigger>
                                            {action.icon && <action.icon />}
                                            <span>{action.label}</span>
                                        </ContextMenuSubTrigger>
                                        {/* Content-sized between the primitive's min-w-[8rem] floor and a
                                            max-w cap: action_name is an unbounded Data field (140 chars),
                                            so a long admin label truncates instead of sprawling the panel. */}
                                        <ContextMenuSubContent className="max-w-64">
                                            {action.children.map((child) => (
                                                <ContextMenuItem key={child.id} onSelect={(event) => selectAction(child, event)}>
                                                    {child.icon && <child.icon />}
                                                    <span className="truncate">{child.label}</span>
                                                </ContextMenuItem>
                                            ))}
                                        </ContextMenuSubContent>
                                    </ContextMenuSub>
                                ) : action.submenu ? (
                                    // Nested PANEL content (read receipts): Radix mounts the content
                                    // only once opened, so anything inside fetches on open.
                                    <ContextMenuSub key={action.id}>
                                        <ContextMenuSubTrigger>
                                            {action.icon && <action.icon />}
                                            <span>{action.label}</span>
                                        </ContextMenuSubTrigger>
                                        <ContextMenuSubContent>{action.submenu()}</ContextMenuSubContent>
                                    </ContextMenuSub>
                                ) : (
                                    <ContextMenuItem
                                        key={action.id}
                                        variant={action.danger ? "destructive" : "default"}
                                        onSelect={(event) => selectAction(action, event)}
                                    >
                                        {action.icon && <action.icon />}
                                        <span>{action.label}</span>
                                    </ContextMenuItem>
                                ),
                            )}
                        </ContextMenuGroup>
                    </Fragment>
                ))}
            </ContextMenuContent>

            {isMobile && (
                // Ownership gate on the GLOBAL target atom: one menu instance is
                // mounted per ChatStream, and a thread page has two streams
                // (channel underneath + thread layer) — without the channel_id
                // check, a thread long-press opened BOTH instances' drawers
                // (the covered one escapes the inert island via vaul's portal).
                // A thread message's channel_id IS the thread id, so each
                // drawer only answers for its own stream's messages.
                <Drawer open={!!target && target.channel_id === channelID} onOpenChange={(open) => !open && closeSheet()}>
                    <DrawerContent
                        className={sheetView === "picker" ? "p-0 pt-1" : ""}
                        showHandle={sheetView !== "picker"}
                        // Don't restore focus on close: the Reply action just focused
                        // the composer (keyboard opening) — the default restore would
                        // yank it right back and dismiss the keyboard.
                        onCloseAutoFocus={(event) => event.preventDefault()}
                    >
                        <DrawerTitle className="sr-only">{_("Message actions")}</DrawerTitle>
                        <DrawerDescription className="sr-only">{_("Actions for this message")}</DrawerDescription>
                        {sheetView === "picker" && menuMessage ? (
                            // Full emoji picker takes over the sheet edge-to-edge (same panel
                            // as the desktop popover); picking closes the whole sheet.
                            // emoji-mart is a shadow-DOM web component, which defeats BOTH
                            // touch layers here: data-vaul-no-drag stops vaul claiming the
                            // swipe as a sheet drag, and the touchmove stopPropagation stops
                            // Radix Dialog's react-remove-scroll (bubble-phase document
                            // listener) from preventDefault-ing it — shadow retargeting makes
                            // it see only the un-scrollable <em-emoji-picker> host, so it
                            // blocks what it can't inspect. With neither in the way, native
                            // scrolling inside the picker just works. The height cap (host
                            // styled from outside) keeps the sheet fixed, overflow inward.
                            <div
                                data-vaul-no-drag
                                onTouchMove={(e) => e.stopPropagation()}
                                className="flex justify-center overflow-hidden [&_em-emoji-picker]:h-[60vh] [&_em-emoji-picker]:w-100vw"
                            >
                                <ReactionPickerPanel perLine={10} message={menuMessage} onClose={closeSheet} />
                            </div>
                        ) : sheetView !== "actions" && menuMessage ? (
                            // Pushed sub-view: the tapped parent action's children.
                            (() => {
                                const parent = actionGroups.flat().find((action) => action.id === sheetView)
                                return (
                                    <div className="flex flex-col gap-1 p-3 pb-6">
                                        <div className="flex items-center gap-1 px-1 pb-2">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                isIconButton
                                                aria-label={_("Back")}
                                                onClick={() => setSheetView("actions")}
                                            >
                                                <ChevronLeft />
                                            </Button>
                                            <span className="text-base font-medium text-ink-gray-8">{parent?.label ?? _("Actions")}</span>
                                        </div>
                                        {parent?.children?.map((child) => (
                                            <SheetActionRow key={child.id} action={child} onDone={closeSheet} />
                                        ))}
                                    </div>
                                )
                            })()
                        ) : (
                            <div className="flex flex-col gap-1 p-3 pb-6">
                                {/* Quick reactions — one tap reacts and dismisses; the smiley
                                    swaps the sheet to the full picker. */}
                                <div className="flex items-center justify-between px-1 pb-2">
                                    {quickEmojis.map((emoji) => (
                                        <Button
                                            key={emoji.id}
                                            variant="ghost"
                                            size="lg"
                                            isIconButton
                                            aria-label={`${_("React with {0}", [emoji.native ? emoji.native : emoji.id ?? ""])}`}
                                            className="rounded-full text-2xl"
                                            onClick={() => {
                                                if (menuMessage) toggleReaction(menuMessage, emoji.native ? emoji.native : emoji.src ?? "", emoji.src ? true : false, emoji.id)
                                                hapticTick()
                                                closeSheet()
                                            }}
                                        >
                                            {emoji.src ? (
                                                <img
                                                    src={fileSrc(emoji.src)}
                                                    alt={emoji.id}
                                                    loading="lazy"
                                                    className="h-6 w-6 object-contain"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                // em-emoji renders from the Apple set (initialized in
                                                // App.tsx) so reactions look the same on every platform
                                                <span className="flex h-6 w-6 items-center justify-center" aria-hidden="true">
                                                    <em-emoji native={emoji.native} set="native" size="1.4em" fallback={emoji.id} />
                                                </span>
                                            )}
                                        </Button>
                                    ))}
                                    <Button
                                        variant="ghost"
                                        size="lg"
                                        isIconButton
                                        aria-label={_("More reactions")}
                                        className="rounded-full bg-surface-gray-2"
                                        onClick={() => setSheetView("picker")}
                                    >
                                        <SmilePlus />
                                    </Button>
                                </div>
                                {actionGroups.map((group, index) => (
                                    <Fragment key={index}>
                                        {index > 0 && <div className="my-1 border-t border-outline-gray-2" />}
                                        {group.map((action) =>
                                            action.children ? (
                                                <Button
                                                    key={action.id}
                                                    variant="ghost"
                                                    size="lg"
                                                    className="w-full justify-start gap-3 active:bg-surface-gray-2"
                                                    onClick={() => setSheetView(action.id)}
                                                >
                                                    {action.icon && <action.icon />}
                                                    {action.label}
                                                    <ChevronRight className="ms-auto text-ink-gray-5" />
                                                </Button>
                                            ) : (
                                                <SheetActionRow key={action.id} action={action} onDone={closeSheet} />
                                            ),
                                        )}
                                    </Fragment>
                                ))}
                            </div>
                        )}
                    </DrawerContent>
                </Drawer>
            )}
        </ContextMenu>
    )
}

/**
 * The toolbar for the store's current copy of `message`: a send confirmed under a still pointer
 * swaps the hovered placeholder for the server's message. Mounted only while hovering, so writes
 * to the channel re-render this, not the whole menu.
 */
const CurrentMessageHoverToolbar = ({ channelID, message, onMenuOpenChange, ...props }: ComponentProps<typeof MessageHoverToolbar> & { channelID: string }) => {
    const channelState = useSyncExternalStore(
        useCallback((onChange: () => void) => channelMessagesStore.subscribe(channelID, onChange), [channelID]),
        () => channelMessagesStore.getState(channelID),
    )
    const current = selectCurrentMessage(channelState, message)
    // Deleting the message unmounts an open toolbar menu without reporting the close;
    // report it here, or hover stays suspended.
    useEffect(() => {
        if (!current) onMenuOpenChange(false)
    }, [current, onMenuOpenChange])
    return current ? <MessageHoverToolbar message={current} onMenuOpenChange={onMenuOpenChange} {...props} /> : null
}

const SheetActionRow = ({ action, onDone }: { action: MessageAction; onDone: () => void }) => (
    <Button
        variant="ghost"
        size="lg"
        theme={action.danger ? "red" : "gray"}
        className={cn("w-full justify-start gap-3", action.danger ? "active:bg-surface-red-2" : "active:bg-surface-gray-2")}
        onClick={() => {
            action.onSelect?.()
            onDone()
        }}
    >
        {action.icon && <action.icon />}
        {action.label}
    </Button>
)
