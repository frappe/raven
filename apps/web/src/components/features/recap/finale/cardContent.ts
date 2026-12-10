import _ from "@lib/translate"
import { compactNumber, formatNumber } from "../format"
import { firstName } from "../sheets/PeopleSheet"
import type { RecapChannel, RecapData, RecapPerson, RecapReaction } from "../types"

/** One tile of the share card: its text, and the data its picture is drawn from. */
export type CardTile = { value: string; label: string; person?: RecapPerson; channel?: RecapChannel; reactions?: RecapReaction[] }

/** From this count up, a tile shows the short form, so three counts fit one row. */
const COMPACT_FROM = 10000
const SHOWN_REACTIONS = 3

const tileCount = (value: number) => (value < COMPACT_FROM ? formatNumber(value) : compactNumber(value))

/** What the card's big number counts. Call while rendering so it translates. */
export function heroCaption(messages: number): string {
    return messages === 1 ? _("message sent") : _("messages sent")
}

/** The share card's tiles, row by row: the counts share a row, then each named stat has its own. Call while rendering so labels translate. */
export function cardRows(recap: RecapData): CardTile[][] {
    return [countTiles(recap), ...namedTiles(recap).map((tile) => [tile])].filter((row) => row.length > 0)
}

function countTiles({ images, links, polls }: RecapData): CardTile[] {
    const tiles: CardTile[] = []
    if (images) tiles.push({ value: tileCount(images.count), label: _("Images") })
    if (links) tiles.push({ value: tileCount(links.count), label: _("Links") })
    if (polls) tiles.push({ value: tileCount(polls.voted), label: _("Polls") })
    return tiles
}

function namedTiles({ people, channels, most_reacted: reacted }: RecapData): CardTile[] {
    const tiles: CardTile[] = []
    const person = people?.[0]
    const channel = channels?.[0]
    if (person) tiles.push({ value: firstName(person), label: _("Most messaged"), person })
    if (channel) tiles.push({ value: channel.channel_name, label: _("Top channel"), channel })
    if (reacted) {
        const value = reacted.count === 1 ? _("1 reaction") : _("{0} reactions", [formatNumber(reacted.count)])
        tiles.push({ value, label: _("Most-reacted message"), reactions: reacted.reactions.slice(0, SHOWN_REACTIONS) })
    }
    return tiles
}
