import _ from "@lib/translate"
import type { SheetId } from "../sheets"

type SheetShell = { label: string; layout: string }

/** Each sheet's accessible name and body layout. Call while rendering so labels translate. */
export function sheetShell(id: SheetId): SheetShell {
    switch (id) {
        case "cover":
            return { label: _("Your year on Raven"), layout: "split cover" }
        case "total":
            return { label: _("Messages this year"), layout: "split" }
        case "quiet":
            return { label: _("A quiet year"), layout: "" }
        case "updates":
            return { label: _("What's new in Raven"), layout: "split" }
    }
}
