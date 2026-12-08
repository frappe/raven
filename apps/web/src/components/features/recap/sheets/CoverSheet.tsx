import type { CSSProperties, ReactNode } from "react"
import { ArrowRight, ChevronDown, Sparkles } from "lucide-react"
import _ from "@lib/translate"
import { compactNumber } from "../format"
import type { Frame, RecapData, SheetProps } from "../types"

/** The recap is optional: without it the cover shows the counting state and no hint. */
type CoverSheetProps = Omit<SheetProps, "recap"> & { recap?: RecapData }

export function CoverSheet({ recap, frame }: CoverSheetProps) {
    return (
        <>
            <div className="copy">
                <h2 className="title xl" data-in="blur" style={{ "--d": "500ms" } as CSSProperties}>{_("Your year on Raven")}</h2>
                <p className="note" data-in="blur" style={{ "--d": "650ms" } as CSSProperties}>
                    {recap ? <CoverNote recap={recap} /> : _("Counting your year…")}
                </p>
                {recap && <ScrollHint frame={frame} />}
            </div>
            <div className="figure deck-wrap" aria-hidden="true">
                <div className="deck">
                    {deckMotifs(recap).map((motif, position) => (
                        <div key={position} className="mini" style={{ "--k": position } as CSSProperties}>
                            <span className="corner">{motif}</span>
                            <span className="big">{motif}</span>
                        </div>
                    ))}
                </div>
            </div>
        </>
    )
}

function CoverNote({ recap }: { recap: RecapData }) {
    const year = String(recap.year)
    return recap.qualifies ? _("{0} in messages, people and channels. It takes about a minute.", [year]) : _("A look back at {0}.", [year])
}

function ScrollHint({ frame }: { frame: Frame }) {
    if (frame === "phone") {
        return (
            <div className="hint" data-in="fade" style={{ "--d": "1500ms" } as CSSProperties}>
                <ChevronDown strokeWidth={2} aria-hidden="true" />
                <span>{_("Scroll")}</span>
            </div>
        )
    }
    return (
        <div className="hint" data-in="fade" style={{ "--d": "1500ms" } as CSSProperties}>
            <span>{_("Scroll, or press")}</span>
            <span role="img" aria-label={_("the right arrow key")}><ArrowRight strokeWidth={2} aria-hidden="true" /></span>
        </div>
    )
}

/** One motif per card in the fanned deck; the first carries the site's total. */
function deckMotifs(recap?: RecapData): ReactNode[] {
    return [
        recap ? <b>{compactNumber(recap.total_messages)}</b> : null,
        <span className="pair"><i /><i /></span>,
        <span className="hashmark">#</span>,
        <span className="lines"><i /><i /><i /></span>,
        <span className="emo">🎉</span>,
        <Sparkles strokeWidth={2} />,
    ]
}
