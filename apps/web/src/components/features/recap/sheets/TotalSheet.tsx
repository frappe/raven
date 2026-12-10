import type { CSSProperties } from "react"
import _, { withElements } from "@lib/translate"
import { formatNumber } from "../format"
import type { SheetProps } from "../types"
import { Numeral } from "./Odometer"

/** The site's message count, and the viewer's share of it. */
export function TotalSheet({ recap }: SheetProps) {
    const yours = recap.your_messages ?? 0
    const mineEvery = yours > 0 ? Math.round(recap.total_messages / yours) : null
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("This year, your team sent")}</p>
                <Numeral value={recap.total_messages} />
                <p className="title sm" data-in="blur" style={{ "--d": "620ms" } as CSSProperties}>{_("messages on Raven.")}</p>
                {yours > 0 && (
                    <p className="note" data-in="blur" style={{ "--d": "1450ms" } as CSSProperties}>
                        <ShareLine yours={yours} ratio={recap.total_messages / yours} />
                    </p>
                )}
            </div>
            <div className="figure" data-in="rise" style={{ "--d": "760ms" } as CSSProperties} aria-hidden="true">
                <div className="card stream">
                    <div className="stream-list">
                        <StreamRows mineEvery={mineEvery} />
                    </div>
                </div>
            </div>
        </>
    )
}

/** Below this many messages in a year, the note calls the viewer brief. */
const FEW_MESSAGES = 100

/** One translated sentence per share, with the bold count placed where each language puts it. */
function ShareLine({ yours, ratio }: { yours: number; ratio: number }) {
    const count = <strong>{formatNumber(yours)}</strong>
    if (ratio < 1.5) return withElements(_("{0} of them were yours. That's most of them."), [count])
    // Up to one in 12, the sparsest the stream draws.
    if (ratio <= 12.4) return withElements(_("{0} of them were yours. That's about one in {1}."), [count, String(Math.round(ratio))])
    // A single message reaches only this branch: the sheet needs 1,000 messages on the site.
    if (yours === 1) return withElements(_("{0} of them was yours. Short and to the point."), [count])
    if (yours < FEW_MESSAGES) return withElements(_("{0} of them were yours. Short and to the point."), [count])
    return withElements(_("{0} of them were yours."), [count])
}

/** Enough rows to fill the card at its tallest through the whole drift. */
const STREAM_ROWS = 11
/** The row that rests clear of the card's fades on both frames. */
const MINE_ROW = 5

/** Skeleton messages; the viewer's recur at their share of the total, held between every 2nd and every 12th row. */
function StreamRows({ mineEvery }: { mineEvery: number | null }) {
    const every = Math.min(12, Math.max(2, mineEvery ?? 12))
    return Array.from({ length: STREAM_ROWS }, (_unused, row) => {
        const mine = mineEvery !== null && row % every === MINE_ROW % every
        return (
            <div key={row} className={mine ? "srow mine" : "srow"}>
                <span className="av" />
                <span className="bars">
                    <i style={{ "--w": `${52 + ((row * 37) % 44)}%` } as CSSProperties} />
                    <i style={{ "--w": `${24 + ((row * 53) % 40)}%` } as CSSProperties} />
                </span>
            </div>
        )
    })
}
