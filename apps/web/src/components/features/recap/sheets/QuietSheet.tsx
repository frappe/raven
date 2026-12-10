import type { CSSProperties } from "react"
import _ from "@lib/translate"
import { formatNumber } from "../format"
import type { SheetProps } from "../types"

/** Shown instead of the recap when the site sent too few messages this year. */
export function QuietSheet({ recap }: SheetProps) {
    return (
        <div className="copy">
            <p className="lead" data-in="blur">{recap.total_messages === 1 ? _("1 message so far") : _("{0} messages so far", [formatNumber(recap.total_messages)])}</p>
            <h2 className="title" data-in="blur" style={{ "--d": "140ms" } as CSSProperties}>{_("It was a quiet year here")}</h2>
            <p className="note" data-in="blur" style={{ "--d": "420ms" } as CSSProperties}>
                {_("A recap needs at least 1,000 messages sent here in a year. Keep talking, and yours will be waiting next December.")}
            </p>
        </div>
    )
}
