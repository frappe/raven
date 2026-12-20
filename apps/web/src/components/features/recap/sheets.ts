import type { RecapData } from "./types"
import { recapUpdates } from "./sheets/copy/updates"

/** Under this many messages in a year the recap does not make a point of the count. */
export const FEW_MESSAGES = 100

export type SheetId =
    | "cover" | "total" | "people" | "channels" | "threads" | "your-threads" | "images" | "memes"
    | "links" | "music" | "polls" | "top-polls" | "reacted" | "updates" | "finale" | "quiet"

/** The sheets to show, in order, for this recap; the cover alone while it is counting. */
export function sheetIds(recap?: RecapData): SheetId[] {
    if (!recap) return ["cover"]
    if (!recap.qualifies) return ["cover", "quiet"]
    const optionalSheets: [SheetId, boolean][] = [
        ["people", !!recap.people?.length],
        ["channels", !!recap.channels?.length],
        ["threads", recap.threads.length > 0],
        ["your-threads", !!recap.your_threads?.length],
        ["images", !!recap.images],
        ["memes", !!recap.memes],
        ["links", !!recap.links],
        ["music", !!recap.music],
        ["polls", !!recap.polls],
        ["top-polls", !!recap.top_polls?.length],
        ["reacted", !!recap.most_reacted],
        ["updates", recapUpdates(recap.year).length > 0],
    ]
    const present = optionalSheets.filter(([, isPresent]) => isPresent).map(([id]) => id)
    return ["cover", "total", ...present, "finale"]
}
