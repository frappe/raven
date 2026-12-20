import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { ArrowRight, ChevronDown, Sparkles } from "lucide-react"
import _, { withElements } from "@lib/translate"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import { compactNumber } from "../format"
import { riffle } from "../motion/riffle"
import type { Frame, RecapData, SheetProps } from "../types"

/** The recap is optional: without it the cover shows its counting state. */
type CoverSheetProps = Omit<SheetProps, "recap"> & { recap?: RecapData }

export function CoverSheet({ recap, frame }: CoverSheetProps) {
    const deckRef = useRef<HTMLDivElement>(null)
    const counting = !recap
    useEffect(() => {
        const deck = deckRef.current
        if (!counting || !deck) return
        return riffle([...deck.querySelectorAll<HTMLElement>(".mini")])
    }, [counting])
    return (
        <>
            <div className="copy" data-state={counting ? "counting" : "ready"}>
                <h2 className="title xl" data-in="blur" style={{ "--d": "500ms" } as CSSProperties}>{_("Your year on Raven")}</h2>
                <p className="note swap" role="status" data-in="blur" style={{ "--d": "650ms" } as CSSProperties}>
                    <span className="wait" aria-hidden={counting ? undefined : true}>{_("Counting your year…")}</span>
                    <span className="ready">{recap && <CoverNote recap={recap} />}</span>
                </p>
                <ScrollHint frame={frame} />
            </div>
            <div className="figure deck-wrap" aria-hidden="true">
                <div ref={deckRef} className="deck">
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

/** Greets the viewer by first name, when the profile has one. */
function CoverNote({ recap }: { recap: RecapData }) {
    const { myProfile } = useCurrentRavenUser()
    const name = myProfile?.first_name || myProfile?.full_name
    const year = String(recap.year)
    return name ? _("Hi {0}, here's a look back at your {1}.", [name, year]) : _("Here's a look back at your {0}.", [year])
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
    const arrowKey = <kbd role="img" aria-label={_("the right arrow key")}><ArrowRight strokeWidth={2} aria-hidden="true" /></kbd>
    return (
        <div className="hint" data-in="fade" style={{ "--d": "1500ms" } as CSSProperties}>
            {withElements(_("Scroll, or press {0}"), [arrowKey])}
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
