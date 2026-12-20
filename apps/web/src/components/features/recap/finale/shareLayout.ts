import type { CardTile } from "./cardContent"

/** A rectangle in card units, from the card's top-left corner. */
export type Box = { x: number; y: number; width: number; height: number }
/** One line of text: `height` is its line box; `tracking` is letter spacing in ems; `ellipsis` cuts it to its width; `tabular` sets its digits in equal widths. */
export type TextLine = Box & { size: number; weight: number; tracking: number; ellipsis: boolean; tabular?: boolean }
export type TileLayout = Box & { tile: CardTile; value: TextLine; label: TextLine; mark?: Box; faces: Box[] }
export type ShareLayout = {
    lockup: { logo: Box; name: TextLine; yearGap: number; yearWeight: number }
    numeral: TextLine
    caption: TextLine
    tiles: TileLayout[]
}

/**
 * Every size here is the same number of card units (--pu) as in finale.css; change the two together.
 * The image is one card wide, so a unit is its width / 224.
 */
export const CARD = { width: 224, height: (224 * 16) / 9 }
const PADDING = 12
const INNER = CARD.width - 2 * PADDING
const LOOSE_INSET = 10
const HEAD_TOP = 8
const LOGO = 20
const LOCKUP = { size: 13, gap: 7, yearPull: -3, weight: 600, yearWeight: 420 }
const HERO = { size: 46, width: INNER - 2 * LOOSE_INSET, tracking: -0.03, weight: 600 }
const CAPTION = { gap: 4, size: 15, line: 1.2, tracking: -0.018, weight: 600 }
const TILES_GAP = 14
const GAP = 6
const TILE = { padX: 10, padY: 8, rowGap: 2, columnGap: 6 }
const VALUE = { size: 15, line: 1.25, weight: 600, tracking: -0.01, countTracking: -0.03 }
const LABEL = { size: 11, line: 1.3, weight: 400, tracking: 0, ellipsis: true }
const AVATAR = { size: 18, gap: 6 }
const GLYPH = { size: 0.84 * VALUE.size, gap: 0.08 * VALUE.size }
const FACE = { size: 1.1 * VALUE.size, gap: 3 }
const TILE_HEIGHT = TILE.padY * 2 + VALUE.size * VALUE.line + TILE.rowGap + LABEL.size * LABEL.line

/** Where everything on the share image sits for these rows; `heroEms` is the hero numeral's width in ems (`numeralEms`). */
export function shareLayout(rows: CardTile[][], heroEms: number): ShareLayout {
    const tilesTop = CARD.height - PADDING - rows.length * TILE_HEIGHT - Math.max(0, rows.length - 1) * GAP
    const heroBottom = rows.length > 0 ? tilesTop - TILES_GAP : CARD.height - PADDING
    return {
        lockup: lockupLayout(),
        ...heroLayout(heroBottom, heroEms),
        tiles: rows.flatMap((row, index) => rowLayout(row, tilesTop + index * (TILE_HEIGHT + GAP))),
    }
}

/** Where the Raven mark, the name and the year sit at the top of a recap picture. */
export function lockupLayout(): ShareLayout["lockup"] {
    const x = PADDING + LOOSE_INSET
    const y = PADDING + HEAD_TOP
    const name = { x: x + LOGO + LOCKUP.gap, y: y + (LOGO - LOCKUP.size) / 2, width: HERO.width - LOGO - LOCKUP.gap, height: LOCKUP.size, size: LOCKUP.size, weight: LOCKUP.weight, tracking: 0, ellipsis: false }
    return { logo: { x, y, width: LOGO, height: LOGO }, name, yearGap: LOCKUP.gap + LOCKUP.yearPull, yearWeight: LOCKUP.yearWeight }
}

function heroLayout(bottom: number, ems: number): Pick<ShareLayout, "numeral" | "caption"> {
    const x = PADDING + LOOSE_INSET
    const size = Math.min(HERO.size, HERO.width / ems)
    const captionHeight = CAPTION.size * CAPTION.line
    const caption = { x, y: bottom - captionHeight, width: HERO.width, height: captionHeight, size: CAPTION.size, weight: CAPTION.weight, tracking: CAPTION.tracking, ellipsis: false }
    const numeral = { x, y: caption.y - CAPTION.gap - size, width: HERO.width, height: size, size, weight: HERO.weight, tracking: HERO.tracking, ellipsis: false, tabular: true }
    return { numeral, caption }
}

/** Tiles in a row share its width equally, with the card's gap between them. */
function rowLayout(row: CardTile[], y: number): TileLayout[] {
    const width = (INNER - (row.length - 1) * GAP) / row.length
    return row.map((tile, index) => tileLayout(tile, { x: PADDING + index * (width + GAP), y, width, height: TILE_HEIGHT }))
}

function tileLayout(tile: CardTile, box: Box): TileLayout {
    const left = box.x + TILE.padX
    const inner = box.width - 2 * TILE.padX
    const lineHeight = VALUE.size * VALUE.line
    const top = box.y + TILE.padY
    const faces = faceBoxes(tile.reactions?.length ?? 0, box.x + box.width - TILE.padX, top + (lineHeight - FACE.size) / 2)
    const artWidth = faces.length > 0 ? box.x + box.width - TILE.padX - faces[0].x + TILE.columnGap : 0
    const { mark, lead } = markLayout(tile, left, top + lineHeight / 2)
    // A count is never cut; it is set tighter instead.
    const named = Boolean(tile.person || tile.channel || tile.reactions)
    const tracking = named ? VALUE.tracking : VALUE.countTracking
    const value = { x: left + lead, y: top, width: inner - artWidth - lead, height: lineHeight, size: VALUE.size, weight: VALUE.weight, tracking, ellipsis: named }
    const labelHeight = LABEL.size * LABEL.line
    const label = { x: left, y: top + lineHeight + TILE.rowGap, width: inner, height: labelHeight, ...LABEL }
    return { ...box, tile, value, label, mark, faces }
}

/** The avatar or the channel mark leading the value, centred on its line; `lead` is the room it takes. */
function markLayout(tile: CardTile, x: number, middle: number): { mark?: Box; lead: number } {
    const square = (size: number) => ({ x, y: middle - size / 2, width: size, height: size })
    if (tile.person) return { mark: square(AVATAR.size), lead: AVATAR.size + AVATAR.gap }
    if (tile.channel) return { mark: square(GLYPH.size), lead: GLYPH.size + GLYPH.gap }
    return { lead: 0 }
}

/** Emoji boxes ending at `right`, in order. */
function faceBoxes(count: number, right: number, y: number): Box[] {
    const start = right - count * FACE.size - Math.max(0, count - 1) * FACE.gap
    return Array.from({ length: count }, (_, index) => ({ x: start + index * (FACE.size + FACE.gap), y, width: FACE.size, height: FACE.size }))
}
