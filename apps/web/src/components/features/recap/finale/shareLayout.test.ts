import { describe, expect, it } from "vitest"
import { CARD, shareLayout, type Box, type ShareLayout } from "./shareLayout"
import type { CardTile } from "./cardContent"
import type { RecapChannel, RecapPerson, RecapReaction } from "../types"

const meera: RecapPerson = { user: "meera@example.com", full_name: "Meera Iyer", first_name: "Meera", channel: "dm", image: null, last_activity: "2026-12-01 10:00:00.000000", count: 40 }
const design: RecapChannel = { name: "c1", channel_name: "design", type: "Open", private: false, count: 10 }
const faces: RecapReaction[] = [{ emoji: "🔥", is_custom: 0, count: 3 }, { emoji: "❤️", is_custom: 0, count: 2 }]

const count = (label: string): CardTile => ({ value: "104", label })
const person: CardTile = { value: "Meera", label: "Most messaged", person: meera }
const channel: CardTile = { value: "design", label: "Top channel", channel: design }
const reacted: CardTile = { value: "86 reactions", label: "Most-reacted message", reactions: faces }
const everyRow = [[count("Images"), count("Links"), count("Polls")], [person], [channel], [reacted]]
const EMS = 2.81

/** Every box the image draws: the logo, the loose text, each tile and everything inside it. */
function boxes(layout: ShareLayout): Box[] {
    const inside = layout.tiles.flatMap((tile) => [tile.value, tile.label, ...(tile.mark ? [tile.mark] : []), ...tile.faces])
    return [layout.lockup.logo, layout.lockup.name, layout.numeral, layout.caption, ...layout.tiles, ...inside]
}

const overlap = (one: Box, other: Box) => one.x < other.x + other.width && other.x < one.x + one.width && one.y < other.y + other.height && other.y < one.y + one.height
const withinCard = (box: Box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= CARD.width && box.y + box.height <= CARD.height + 1e-9
const within = (inner: Box, outer: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width + 1e-9 && inner.y + inner.height <= outer.y + outer.height + 1e-9

/** Loose items never touch each other or a tile; tiles never touch each other. */
function expectNoOverlap(layout: ShareLayout) {
    const loose = [layout.lockup.logo, layout.lockup.name, layout.numeral, layout.caption]
    const blocks = [...loose, ...layout.tiles]
    blocks.forEach((block, index) => blocks.slice(index + 1).forEach((later) => expect(overlap(block, later)).toBe(false)))
    for (const tile of layout.tiles) {
        const parts = [tile.value, tile.label, ...(tile.mark ? [tile.mark] : []), ...tile.faces]
        parts.forEach((part) => expect(within(part, tile)).toBe(true))
        parts.forEach((part, index) => parts.slice(index + 1).forEach((later) => expect(overlap(part, later)).toBe(false)))
    }
}

describe("shareLayout", () => {
    it("is the card's 9:16, 224 units wide", () => {
        expect(CARD.width).toBe(224)
        expect(CARD.height).toBeCloseTo(398.22, 2)
    })

    it("sits the hero on the bottom padding when there are no tiles", () => {
        const layout = shareLayout([], EMS)
        expect(layout.tiles).toEqual([])
        expect(layout.caption.y + layout.caption.height).toBeCloseTo(CARD.height - 12)
        expectNoOverlap(layout)
    })

    it.each([1, 2, 3])("shares the counts row's width equally among %i tiles, with the card's gap", (tiles) => {
        const row = [count("Images"), count("Links"), count("Polls")].slice(0, tiles)
        const layout = shareLayout([row], EMS)
        const width = (200 - 6 * (tiles - 1)) / tiles
        layout.tiles.forEach((tile, index) => {
            expect(tile.width).toBeCloseTo(width)
            expect(tile.x).toBeCloseTo(12 + index * (width + 6))
        })
        const last = layout.tiles[tiles - 1]
        expect(last.x + last.width).toBeCloseTo(212)
        expect(last.y + last.height).toBeCloseTo(CARD.height - 12)
        expectNoOverlap(layout)
    })

    it("stacks every row up from the bottom padding, the hero 14 units above", () => {
        const layout = shareLayout(everyRow, EMS)
        expect(layout.tiles).toHaveLength(6)
        const tops = [...new Set(layout.tiles.map((tile) => tile.y))]
        expect(tops).toHaveLength(4)
        tops.slice(1).forEach((top, index) => expect(top - (tops[index] + layout.tiles[0].height)).toBeCloseTo(6))
        expect(layout.tiles[5].y + layout.tiles[5].height).toBeCloseTo(CARD.height - 12)
        expect(layout.tiles[0].y - (layout.caption.y + layout.caption.height)).toBeCloseTo(14)
        expectNoOverlap(layout)
        boxes(layout).forEach((box) => expect(withinCard(box)).toBe(true))
    })

    it("leads a person's and a channel's name with their mark, and gives emoji their own column", () => {
        const [, , , personTile, channelTile, reactedTile] = shareLayout(everyRow, EMS).tiles
        expect(personTile.mark?.width).toBe(18)
        expect(personTile.value.x).toBeCloseTo(personTile.x + 10 + 18 + 6)
        expect(channelTile.value.x).toBeCloseTo(channelTile.x + 10 + 15 * 0.92)
        expect(reactedTile.faces).toHaveLength(2)
        expect(reactedTile.value.x + reactedTile.value.width + 6).toBeCloseTo(reactedTile.faces[0].x)
        expect(reactedTile.faces[1].x + reactedTile.faces[1].width).toBeCloseTo(reactedTile.x + reactedTile.width - 10)
        expect(reactedTile.label.width).toBeCloseTo(reactedTile.width - 20)
    })

    it("shrinks a long hero numeral to 180 units, and never grows one past 46", () => {
        expect(shareLayout([], 1).numeral.size).toBe(46)
        expect(shareLayout([], 6).numeral.size).toBeCloseTo(30)
        expect(shareLayout([], 6).numeral.width).toBe(180)
    })

    it("cuts names and labels to their width, never a count or the hero", () => {
        const layout = shareLayout(everyRow, EMS)
        expect(layout.numeral.ellipsis).toBe(false)
        expect(layout.numeral.tabular).toBe(true)
        expect(layout.tiles.slice(0, 3).every((tile) => !tile.value.ellipsis)).toBe(true)
        expect(layout.tiles.slice(3).every((tile) => tile.value.ellipsis)).toBe(true)
        expect(layout.tiles.every((tile) => tile.label.ellipsis)).toBe(true)
    })
})
