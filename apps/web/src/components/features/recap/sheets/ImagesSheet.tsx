import type { CSSProperties } from "react"
import _ from "@lib/translate"
import { ReservedImage } from "@components/features/message/renderers/ReservedImage"
import { formatNumber } from "../format"
import type { RecapImages, SheetProps } from "../types"
import { Odometer } from "./Odometer"

/** How many images the viewer shared, over a contact sheet of the picked ones. */
export function ImagesSheet({ recap }: SheetProps) {
    const images = recap.images
    if (!images) return null
    const weekly = Math.round(images.count / 52)
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("Along the way, you shared")}</p>
                <div className="numeral" data-in="fade" style={{ "--d": "120ms" } as CSSProperties}>
                    <Odometer value={images.count} />
                </div>
                <p className="title sm" data-in="blur" style={{ "--d": "560ms" } as CSSProperties}>
                    {images.count === 1 ? _("image.") : _("images.")}
                </p>
                <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                    {weekly > 1
                        ? _("That's about {0} a week. Sometimes it's easier to show than explain.", [formatNumber(weekly)])
                        : _("Sometimes it's easier to show than explain.")}
                </p>
            </div>
            {images.picks.length > 0 && (
                <div className="figure">
                    <Mosaic images={images} />
                </div>
            )}
        </>
    )
}

/** The picked pictures, the first one largest, then a tile counting the rest. */
function Mosaic({ images }: { images: RecapImages }) {
    const more = images.count - images.picks.length
    const tiles = images.picks.length + (more > 0 ? 1 : 0)
    return (
        <div className="card mosaic" data-in="rise" data-tiles={tiles} style={{ "--d": "420ms" } as CSSProperties} aria-hidden="true">
            {images.picks.map((image, position) => (
                <div key={image.message} className="shot" style={{ "--k": position } as CSSProperties}>
                    <ReservedImage src={image.file} alt="" />
                </div>
            ))}
            {more > 0 && (
                <div className="shot more" style={{ "--k": images.picks.length } as CSSProperties}>+{formatNumber(more)}</div>
            )}
        </div>
    )
}
