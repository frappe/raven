import { useEffect, useRef, type CSSProperties, type RefObject } from "react"
import _, { withElements } from "@lib/translate"
import { textDirection } from "@lib/locale"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import { ReservedImage } from "@components/features/message/renderers/ReservedImage"
import { EmojiFace } from "@components/common/EmojiFace"
import { hapticTap } from "@utils/haptics"
import { TeaserText } from "@components/common/TeaserText"
import { formatNumber } from "../format"
import { PileCanvas } from "../motion/PileCanvas"
import type { Frame, RecapMostReacted, RecapReaction, SheetProps } from "../types"
import { messageUrl, Opens } from "../links"
import { RecapAvatar } from "./PeopleSheet"
import { Statement } from "./Statement"

/** The viewer's most-reacted message, its reactions falling into a pile from their badges. */
export function ReactedSheet({ recap, live, frame }: SheetProps) {
    const reacted = recap.most_reacted
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const figureRef = useRef<HTMLDivElement>(null)
    const numeralRef = useRef<HTMLSpanElement>(null)
    useReactionPile({ reacted, live, frame, canvasRef, figureRef, numeralRef })
    if (!reacted) return null
    return (
        <>
            <canvas ref={canvasRef} className="pile" aria-hidden="true" />
            <div className="copy">
                <Statement
                    sentence={reactedSentence(reacted)}
                    figure={
                        <div className="numeral" data-in="fade" role="img" aria-label={formatNumber(reacted.count)} style={{ "--d": "120ms" } as CSSProperties}>
                            <span ref={numeralRef}>{formatNumber(reacted.count)}</span>
                        </div>
                    }
                    inline={[<span dir="auto">#{reacted.channel_name}</span>]}
                    tailDelay="420ms"
                />
            </div>
            <div ref={figureRef} className="figure">
                {(reacted.text || reacted.file) && <MessageCard message={reacted.message} text={reacted.text} file={reacted.file} frame={frame} />}
                <div className="badges" role="group" aria-label={_("Message reactions")}>
                    <ReactionBadges reactions={reacted.reactions} />
                </div>
            </div>
        </>
    )
}

/** The message as a row: the viewer's avatar, "You", its picture and the text, clamped to four lines. */
function MessageCard({ message, text, file, frame }: { message: string; text: string; file: string | null; frame: Frame }) {
    const { myProfile } = useCurrentRavenUser()
    return (
        <Opens href={messageUrl(message)} frame={frame} className="card message" data-in="rise" style={{ "--d": "380ms" } as CSSProperties}>
            {myProfile && <RecapAvatar user={myProfile} />}
            <div className="m-body">
                <b className="m-head">{_("You")}</b>
                {file && (
                    <div className="shot" style={{ "--k": 0 } as CSSProperties}>
                        <ReservedImage src={file} alt={_("Photo")} />
                    </div>
                )}
                {text && <p className="m-text" dir={textDirection(text)}><TeaserText text={text} /></p>}
            </div>
        </Opens>
    )
}

/** One translated sentence per place and count: `{0}` is the count, `{1}` the channel with its hash. */
function reactedSentence(reacted: RecapMostReacted): string {
    const single = reacted.count === 1
    if (reacted.in_direct_message) {
        return single ? _("Your most-reacted message got {0} reaction in a direct message.") : _("Your most-reacted message got {0} reactions in a direct message.")
    }
    if (!reacted.channel_name) return single ? _("Your most-reacted message got {0} reaction.") : _("Your most-reacted message got {0} reactions.")
    return single ? _("Your most-reacted message got {0} reaction in {1}.") : _("Your most-reacted message got {0} reactions in {1}.")
}

/** The most badges, two rows on a phone while every count is under a hundred; past this, the first seven reactions get one and a more badge stands for the rest. */
const OWN_BADGE_LIMIT = 8

/** One badge per reaction, or seven and a more badge, their numbers adding up to every reaction. */
function ReactionBadges({ reactions }: { reactions: RecapReaction[] }) {
    const own = reactions.length > OWN_BADGE_LIMIT ? reactions.slice(0, OWN_BADGE_LIMIT - 1) : reactions
    const rest = reactions.slice(own.length)
    return (
        <>
            {own.map((reaction, position) => <ReactionBadge key={reaction.emoji} reaction={reaction} position={position} />)}
            {rest.length > 0 && <MoreBadge count={rest.reduce((sum, reaction) => sum + reaction.count, 0)} position={own.length} />}
        </>
    )
}

/** A screen reader hears the final count; the visible count rises with the pile in the final count's width, so badges hold still. */
function ReactionBadge({ reaction, position }: { reaction: RecapReaction; position: number }) {
    const count = formatNumber(reaction.count)
    const face = reaction.is_custom ? { id: reaction.emoji, src: reaction.emoji } : { id: reaction.emoji, native: reaction.emoji }
    return (
        <span className="badge" role="img" aria-label={reaction.is_custom ? _("Custom emoji, {0}", [count]) : `${reaction.emoji} ${count}`} style={{ "--k": position } as CSSProperties}>
            <span className="emo"><EmojiFace emoji={face} /></span>
            <b data-count style={{ minWidth: `${count.length}ch` }}>{count}</b>
        </span>
    )
}

/** The reactions without a badge of their own, as "+N"; the number sits in the final count's width like the others. */
function MoreBadge({ count, position }: { count: number; position: number }) {
    const formatted = formatNumber(count)
    const number = <b data-count style={{ minWidth: `${formatted.length}ch` }}>{formatted}</b>
    return (
        <span className="badge more" role="img" aria-label={_("{0} more reactions", [formatted])} style={{ "--k": position } as CSSProperties}>
            {withElements(_("+{0}"), [number])}
        </span>
    )
}

type PileProps = {
    reacted: RecapMostReacted | null | undefined
    live: boolean
    frame: Frame
    canvasRef: RefObject<HTMLCanvasElement | null>
    figureRef: RefObject<HTMLDivElement | null>
    numeralRef: RefObject<HTMLSpanElement | null>
}

/** Plays the pile while the sheet is live and writes the rising counts; with reduced motion the final counts stay. */
function useReactionPile({ reacted, live, frame, canvasRef, figureRef, numeralRef }: PileProps) {
    useEffect(() => {
        const canvas = canvasRef.current, figure = figureRef.current, numeral = numeralRef.current
        if (!live || !reacted || !canvas || !figure || !numeral) return
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
        const counts = [...figure.querySelectorAll<HTMLElement>("[data-count]")]
        const badges = [...figure.querySelectorAll<HTMLElement>(".badge")]
        const pile = new PileCanvas({
            canvas,
            reactions: reacted.reactions,
            badges: Array.from(reacted.reactions.keys(), (kind) => badges[badgeOf(kind, badges.length)]),
            // Only the desktop frame's pager sits over the sheet's floor; the selector carries the frame.
            obstacle: canvas.closest(".recap")?.querySelector<HTMLElement>('.recap[data-frame="desktop"] .pager') ?? null,
            // A tap on the phone as reactions land, while this sheet is the one in front.
            onLand: () => { if (frame === "phone" && canvas.closest(".sheet.current")) hapticTap() },
            onProgress: (kindShares, share) => {
                numeral.textContent = formatNumber(Math.round(reacted.count * share))
                risenBadgeCounts(reacted.reactions, kindShares, counts.length).forEach((total, badge) => {
                    counts[badge].textContent = formatNumber(Math.round(total))
                })
            },
        })
        pile.start()
        return () => pile.stop()
    }, [live, reacted, frame, canvasRef, figureRef, numeralRef])
}

/** The badge a reaction falls from: its own, or the last badge, which is the more badge when there is one. */
function badgeOf(kind: number, badgeCount: number): number {
    return Math.min(kind, badgeCount - 1)
}

/** Each badge's count so far: its reaction's, or the sum over the reactions the more badge stands for. */
function risenBadgeCounts(reactions: RecapReaction[], kindShares: number[], badgeCount: number): number[] {
    const totals = new Array<number>(badgeCount).fill(0)
    reactions.forEach((reaction, kind) => { totals[badgeOf(kind, badgeCount)] += reaction.count * kindShares[kind] })
    return totals
}
