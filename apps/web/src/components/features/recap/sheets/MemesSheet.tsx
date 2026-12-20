import { useRef, useState, type CSSProperties } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import _, { withElements } from "@lib/translate"
import { lineSign, textDirection } from "@lib/locale"
import { Button } from "@components/ui/button"
import { useDirection } from "@components/ui/direction"
import { useUser } from "@hooks/useUser"
import { BRAND, BrandIcon } from "@components/features/message/renderers/BrandIcons"
import { ReservedImage } from "@components/features/message/renderers/ReservedImage"
import { formatNumber } from "../format"
import { Opens, useOpenPictures } from "../links"
import type { Frame, RecapImage, RecapMeme, RecapPost, SheetProps } from "../types"
import { Tile } from "./ImagesSheet"
import { RecapAvatar } from "./PeopleSheet"

const isPicture = (meme: RecapMeme): meme is RecapMeme & RecapImage => !!meme.file

/** The most-reacted images and posts of the memes channel, one at a time. */
export function MemesSheet({ recap, frame }: SheetProps) {
    const memes = recap.memes
    const pictures = (memes?.picks ?? []).filter(isPicture)
    const openPicture = useOpenPictures(pictures, frame)
    if (!memes) return null
    const open = openPicture && ((meme: RecapMeme & RecapImage) => openPicture(pictures.indexOf(meme)))
    const top = <strong>{formatNumber(memes.picks[0].reactions)}</strong>
    return (
        <>
            <div className="copy">
                <h2 className="title" data-in="blur">{_("The funniest memes of {0}", [String(recap.year)])}</h2>
                <p className="note" data-in="blur" style={{ "--d": "300ms" } as CSSProperties}>
                    {memes.picks[0].reactions === 1
                        ? withElements(_("The top one got {0} reaction."), [top])
                        : withElements(_("The top one got {0} reactions."), [top])}
                </p>
            </div>
            <div className="figure"><Reel memes={memes.picks} frame={frame} onOpen={open} /></div>
        </>
    )
}

type ReelProps = { memes: RecapMeme[]; frame: Frame; onOpen: ((meme: RecapMeme & RecapImage) => void) | null }

/** The memes on a strip that slides sideways: a swipe on a phone, the two buttons on desktop. */
function Reel({ memes, frame, onOpen }: ReelProps) {
    const strip = useRef<HTMLDivElement>(null)
    const sign = lineSign(useDirection())
    const slide = (step: number) => strip.current?.scrollBy({ left: sign * step * strip.current.clientWidth * 0.8, behavior: "smooth" })
    return (
        <div className="reel" data-in="rise" style={{ "--d": "420ms" } as CSSProperties}>
            <div ref={strip} className="strip scroll-fade-x">
                {memes.map((meme, position) => <Meme key={meme.message} meme={meme} frame={frame} position={position} onOpen={onOpen} />)}
            </div>
            {frame === "desktop" && memes.length > 1 && (
                <div className="reel-nav">
                    <Button className="icon-btn" variant="outline" isIconButton aria-label={_("Previous meme")} onClick={() => slide(-1)}><ChevronLeft className="rtl:rotate-180" aria-hidden="true" /></Button>
                    <Button className="icon-btn" variant="outline" isIconButton aria-label={_("Next meme")} onClick={() => slide(1)}><ChevronRight className="rtl:rotate-180" aria-hidden="true" /></Button>
                </div>
            )}
        </div>
    )
}

type MemeProps = { meme: RecapMeme; frame: Frame; position: number; onOpen: ReelProps["onOpen"] }

/** One meme, shown whole. Under it: its place, who sent it, and its reactions. */
function Meme({ meme, frame, position, onOpen }: MemeProps) {
    const sender = useUser(meme.owner)
    const style = { "--k": position } as CSSProperties
    return (
        <figure className="card frame">
            {meme.post && <Post post={meme.post} frame={frame} style={style} />}
            {isPicture(meme) && (
                <Tile style={style} onOpen={onOpen && (() => onOpen(meme))}>
                    <ReservedImage src={meme.file} alt="" className="object-contain" />
                </Tile>
            )}
            <figcaption>
                <b>#{formatNumber(position + 1)}</b>
                {sender && <span className="by"><RecapAvatar user={sender} /><span className="name">{sender.full_name}</span></span>}
                <span>{meme.reactions === 1 ? _("1 reaction") : _("{0} reactions", [formatNumber(meme.reactions)])}</span>
            </figcaption>
        </figure>
    )
}

/** A post on X: who wrote it, what it says, and its picture when it has one. On desktop it opens the post. */
function Post({ post, frame, style }: { post: RecapPost; frame: Frame; style: CSSProperties }) {
    const [pictureFailed, setPictureFailed] = useState(false)
    return (
        <Opens href={post.url} frame={frame} className="shot post" style={style}>
            <span className="post-by"><BrandIcon brand={BRAND.x} className="size-4 shrink-0" /><bdi>{post.author}</bdi></span>
            <p dir={textDirection(post.text)}>{post.text}</p>
            {post.image && !pictureFailed && (
                <img src={post.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setPictureFailed(true)} />
            )}
        </Opens>
    )
}
