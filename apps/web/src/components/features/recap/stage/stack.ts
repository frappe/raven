/** A sheet's placement; shifts are in pixels. */
export type SheetPose = { shift: number; bodyShift: number; scale: number; dim: number }

const BODY_LAG = 0.2
const COVERED_SHIFT = 0.05
const COVERED_SHRINK = 0.06
const COVERED_DIM = 0.72
const CORNER_RATE = 7
/** Just short of a full sheet, so a rest position a fraction of a pixel off leaves no neighbour visible. */
const NEAR_LIMIT = 0.998

/** An incoming sheet rides in with the scroll; a covered sheet sinks back and dims. */
export function sheetPose(offset: number, size: number, still: boolean): SheetPose {
    if (offset >= 0) {
        const shift = offset * size
        return { shift, bodyShift: still ? 0 : shift * BODY_LAG, scale: 1, dim: 0 }
    }
    const covered = -offset
    return {
        shift: still ? 0 : -covered * size * COVERED_SHIFT,
        bodyShift: 0,
        scale: still ? 1 : 1 - covered * COVERED_SHRINK,
        dim: covered * COVERED_DIM,
    }
}

/** Near sheets are visible and positioned; the rest are hidden. */
export function isNear(offset: number): boolean {
    return Math.abs(offset) < NEAR_LIMIT
}

export function becomesLive(offset: number): boolean {
    return Math.abs(offset) < 0.5
}

/** The share of the base corner radius on a sheet's leading edge, 0 to 1. */
export function sheetRadius(offset: number, index: number): number {
    if (index === 0) return 0
    return Math.min(1, Math.max(0, offset) * CORNER_RATE)
}
