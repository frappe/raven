import type { CSSProperties } from "react"
import _ from "@lib/translate"
import type { SheetProps } from "../types"
import { recapUpdates } from "./copy/updates"

/** What shipped in Raven this year. */
export function UpdatesSheet({ recap }: SheetProps) {
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("Meanwhile, in the app")}</p>
                <h2 className="title" data-in="blur" style={{ "--d": "140ms" } as CSSProperties}>{_("Raven picked up a lot this year")}</h2>
            </div>
            <div className="figure">
                <ul className="features">
                    {recapUpdates(recap.year).map(({ icon: Icon, title, note }, position) => (
                        <li key={title} className="feature" style={{ "--k": position } as CSSProperties}>
                            <span className="f-icon"><Icon strokeWidth={2} aria-hidden="true" /></span>
                            <span>
                                <span className="f-title">{title}</span>
                                <span className="f-note">{note}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        </>
    )
}
