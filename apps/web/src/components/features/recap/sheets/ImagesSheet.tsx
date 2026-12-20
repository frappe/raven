import type { CSSProperties, ReactNode } from "react"
import _ from "@lib/translate"
import { ReservedImage } from "@components/features/message/renderers/ReservedImage"
import { formatNumber } from "../format"
import { useOpenPictures } from "../links"
import type { Frame, RecapImage, SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { Statement } from "./Statement"

/** How many images the viewer shared, over a pile of the picked ones. */
export function ImagesSheet({ recap, frame }: SheetProps) {
    const images = recap.images
    const open = useOpenPictures(images?.picks ?? [], frame)
    if (!images) return null
    const weekly = Math.round(images.count / 52)
    return (
        <>
            <div className="copy">
                <Statement
                    sentence={images.count === 1 ? _("Along the way, you shared {0} image.") : _("Along the way, you shared {0} images.")}
                    figure={<Numeral value={images.count} />}
                    tailDelay="560ms"
                />
                <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                    {weekly > 1
                        ? _("That's about {0} a week. Sometimes it's easier to show than explain.", [formatNumber(weekly)])
                        : _("Sometimes it's easier to show than explain.")}
                </p>
            </div>
            {images.picks.length > 0 && (
                <div className="figure"><Pile pictures={images.picks} frame={frame} onOpen={open} /></div>
            )}
        </>
    )
}

/** The pile's room, in the recap's unit. */
const PILE = { desktop: { width: 470, height: 340 }, phone: { width: 330, height: 250 } }
const PILE_SIZE = 4
/** The share of a card under the top one that shows past the top one's edge. */
const PEEK = 0.42

type Place = { width: number; height: number; x: number; y: number; turn: number }

/** A card's size from its picture's shape. A picture without stored sizes is taken as 4:3. */
function cardSize({ width, height }: RecapImage, frame: Frame): Pick<Place, "width" | "height"> {
    const shape = width && height ? width / height : 4 / 3
    const cardWidth = Math.min(PILE[frame].width * 0.54, PILE[frame].height * 0.7 * shape)
    return { width: cardWidth, height: cardWidth / shape }
}

/**
 * Where each card of the pile sits. The first is on top in the middle. The next two lean out to
 * either side and the fourth drops below, each far enough to show `PEEK` of itself.
 */
function pilePlaces(pictures: RecapImage[], frame: Frame): Place[] {
    const sizes = pictures.map((picture) => cardSize(picture, frame))
    const top = sizes[0]
    const aside = (width: number) => (top.width - width) / 2 + PEEK * width
    const below = (height: number) => (top.height - height) / 2 + PEEK * height
    const spots = [
        () => ({ x: 0, y: 0, turn: -2 }),
        ({ width }: (typeof sizes)[number]) => ({ x: aside(width), y: 14, turn: 7 }),
        ({ width }: (typeof sizes)[number]) => ({ x: -aside(width), y: 22, turn: -8 }),
        ({ height }: (typeof sizes)[number]) => ({ x: 18, y: below(height), turn: 4 }),
    ]
    return sizes.map((size, position) => ({ ...size, ...spots[position](size) }))
}

type PileProps = { pictures: RecapImage[]; frame: Frame; onOpen: ((index: number) => void) | null }

/** The best pictures as a loose pile of photos. It spreads further on hover, and with `onOpen` a photo opens in the viewer. */
function Pile({ pictures, frame, onOpen }: PileProps) {
    const cards = pictures.slice(0, PILE_SIZE)
    const places = pilePlaces(cards, frame)
    return (
        <div className="pile-of-photos" style={{ "--pile-h": PILE[frame].height } as CSSProperties} aria-hidden={onOpen ? undefined : true}>
            {cards.map((picture, position) => {
                const { width, height, x, y, turn } = places[position]
                const style = { "--k": position, "--x": x, "--y": y, "--turn": turn, "--w": width, aspectRatio: `${width} / ${height}` } as CSSProperties
                return (
                    <Tile key={picture.message} style={style} onOpen={onOpen && (() => onOpen(position))}>
                        <ReservedImage src={picture.file} alt="" />
                    </Tile>
                )
            })}
        </div>
    )
}

/** A picture's box. With `onOpen` it is a button that opens the picture. */
export function Tile({ style, onOpen, children }: { style: CSSProperties; onOpen: (() => void) | null; children: ReactNode }) {
    if (!onOpen) return <div className="shot" style={style}>{children}</div>
    return <button type="button" className="shot" style={style} aria-label={_("Open image")} onClick={onOpen}>{children}</button>
}
