import { useEffect, useRef, type CSSProperties, type RefObject } from "react"
import { EmojiFace } from "@components/common/EmojiFace"
import { hapticThud } from "@utils/haptics"
import { formatNumeral, numeralEms } from "../format"
import { Lockup } from "../RecapChrome"
import { avatarUser, RecapAvatar } from "../sheets/PeopleSheet"
import { ChannelGlyph } from "../sheets/ChannelsSheet"
import type { Frame, RecapData, RecapReaction } from "../types"
import { cardRows, heroCaption, type CardTile } from "./cardContent"
import { CardTilt } from "./CardTilt"

type ShareCardProps = { recap: RecapData; live: boolean; frame: Frame; cardRef: RefObject<HTMLDivElement | null> }

/** The wait before the card pops in. */
const POP_DELAY_MS = 200

/** The person's year as tiles on one 9:16 card that leans toward the pointer, a finger or the phone's tilt while live. */
export function ShareCard({ recap, live, frame, cardRef }: ShareCardProps) {
    const wrapRef = useRef<HTMLDivElement>(null)
    useCardTilt(wrapRef, live)
    usePopThud(live, frame)
    const yours = recap.your_messages ?? 0
    const rows = cardRows(recap)
    // Each tile's place in the entrance: the hero is first, then the tiles in reading order.
    const tilesBefore = rows.map((_row, index) => rows.slice(0, index).flat().length)
    return (
        <div ref={wrapRef} className="poster-wrap" data-in="pop" style={{ "--d": `${POP_DELAY_MS}ms` } as CSSProperties}>
            <i className="poster-shade" aria-hidden="true" />
            <div ref={cardRef} className="poster">
                <div className="poster-head">
                    <Lockup year={recap.year} />
                </div>
                <div className="poster-hero">
                    <div className="poster-item" style={{ "--k": 0, "--ems": numeralEms(yours) } as CSSProperties}>
                        <b>{formatNumeral(yours)}</b>
                        <span>{heroCaption(yours)}</span>
                    </div>
                </div>
                {rows.length > 0 && (
                    <div className="poster-tiles">
                        {rows.map((row, rowIndex) => (
                            <div key={rowIndex} className="poster-row">
                                {row.map((tile, column) => <Tile key={tile.label} tile={tile} position={tilesBefore[rowIndex] + column + 1} />)}
                            </div>
                        ))}
                    </div>
                )}
                <i className="rim" aria-hidden="true">
                    <i className="rim-light" />
                </i>
            </div>
        </div>
    )
}

/** Runs the tilt while the card is live, unless the viewer prefers reduced motion. */
function useCardTilt(wrapRef: RefObject<HTMLDivElement | null>, live: boolean) {
    useEffect(() => {
        const wrap = wrapRef.current
        if (!live || !wrap || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
        const tilt = new CardTilt(wrap)
        tilt.start()
        return () => tilt.stop()
    }, [wrapRef, live])
}

/** A thud on the phone as the card pops in; reduced motion has no pop. */
function usePopThud(live: boolean, frame: Frame) {
    useEffect(() => {
        if (!live || frame !== "phone" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
        const timer = setTimeout(hapticThud, POP_DELAY_MS)
        return () => clearTimeout(timer)
    }, [live, frame])
}

/** A value with what it counts beneath; a person or a channel leads the value, emoji sit beside it. */
function Tile({ tile, position }: { tile: CardTile; position: number }) {
    const count = !tile.person && !tile.channel && !tile.reactions
    return (
        <div className={count ? "tile count poster-item" : "tile poster-item"} style={{ "--k": position } as CSSProperties}>
            <b>
                {tile.person && <RecapAvatar user={avatarUser(tile.person)} />}
                {tile.channel && <ChannelGlyph channel={tile.channel} className="tile-glyph" />}
                <span className="tile-name">{tile.value}</span>
            </b>
            <span className="tile-label">{tile.label}</span>
            {tile.reactions && <TileEmoji reactions={tile.reactions} />}
        </div>
    )
}

/** The tile's value already says how many reactions, so the faces are decoration. */
function TileEmoji({ reactions }: { reactions: RecapReaction[] }) {
    return (
        <span className="tile-art" aria-hidden="true">
            {reactions.map(({ emoji, is_custom }) => (
                <span key={emoji} className="emo">
                    <EmojiFace emoji={is_custom ? { id: emoji, src: emoji } : { id: emoji, native: emoji }} />
                </span>
            ))}
        </span>
    )
}
