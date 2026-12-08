import type { RecapData } from "./types"
import { recapUpdates } from "./sheets/updates"

export type SheetId = "cover" | "total" | "updates" | "quiet"

/** The sheets to show, in order, for this recap. */
export function sheetIds(recap: RecapData): SheetId[] {
    if (!recap.qualifies) return ["cover", "quiet"]
    return recapUpdates(recap.year).length > 0 ? ["cover", "total", "updates"] : ["cover", "total"]
}
