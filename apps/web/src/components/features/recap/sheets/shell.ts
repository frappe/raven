import _ from "@lib/translate"
import type { SheetId } from "../sheets"

type SheetShell = { label: string; layout: string }

/** Each sheet's accessible name and body layout. Call while rendering so labels translate. */
export function sheetShell(id: SheetId): SheetShell {
    switch (id) {
        case "cover":
            return { label: _("Your year on Raven"), layout: "split" }
        case "total":
            return { label: _("Messages this year"), layout: "split" }
        case "people":
            return { label: _("Who you messaged most"), layout: "split people" }
        case "channels":
            return { label: _("Your top channels"), layout: "split" }
        case "threads":
            return { label: _("The longest threads"), layout: "split" }
        case "your-threads":
            return { label: _("Threads you were part of"), layout: "split" }
        case "images":
            return { label: _("Images you shared"), layout: "split" }
        case "memes":
            return { label: _("The top memes"), layout: "split" }
        case "music":
            return { label: _("The top music links"), layout: "split" }
        case "top-polls":
            return { label: _("The biggest polls"), layout: "split" }
        case "links":
            return { label: _("Links you shared"), layout: "split" }
        case "polls":
            return { label: _("Polls you voted in"), layout: "split" }
        case "reacted":
            return { label: _("Your most-reacted message"), layout: "split reacted" }
        case "finale":
            return { label: _("Your year on one card"), layout: "split finale" }
        case "quiet":
            return { label: _("A quiet year"), layout: "" }
        case "updates":
            return { label: _("What's new in Raven"), layout: "split" }
    }
}
