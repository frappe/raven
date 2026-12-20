import _ from "@lib/translate"
import { firstName, formatNumber } from "../format"
import type { RecapPerson } from "../types"
import { drawPng, loadFonts, paintAvatar, paintLockup, text, type Painter } from "./painter"
import { CARD, type Box, type TextLine } from "./shareLayout"
import { loadAvatar, readTheme, type Avatar } from "./sharePictures"

/** Sizes in card units, as the share card's are. */
const TEXT_X = 22
const TEXT = { x: TEXT_X, width: CARD.width - 2 * TEXT_X, tracking: 0, ellipsis: true }
const QUESTION: TextLine = { ...TEXT, y: 60, height: 15, size: 11, weight: 500 }
const ANSWER: TextLine = { ...TEXT, y: 77, height: 34, size: 30, weight: 600, tracking: -0.03 }
const ROWS = { top: 126, bottom: 14, x: 12, width: CARD.width - 24, height: 30, gap: 4, radius: 8 }
const RANK = { x: 9, width: 10, size: 9 }
const AVATAR = { x: 25, size: 20 }
const NAME = { x: 53, size: 12.5 }
const COUNT = { width: 34, right: 10, size: 12 }

/** The people slide as a flat PNG in the theme on screen: the question, the answer and the ranked list. `list` is the list on the slide. */
export async function drawPeopleImage(list: HTMLElement, people: RecapPerson[], year: number): Promise<Blob> {
    const theme = readTheme(list)
    const [avatars] = await Promise.all([Promise.all(people.map((person) => loadAvatar(list, person))), loadFonts(theme.fontFamily)])
    const logo = list.closest(".recap")?.querySelector<HTMLImageElement>(".lockup img") ?? undefined
    const height = ROWS.top + people.length * (ROWS.height + ROWS.gap) - ROWS.gap + ROWS.bottom
    return drawPng(height, (context) => {
        const painter = { context, theme }
        context.fillStyle = theme.card
        context.fillRect(0, 0, CARD.width, height)
        paintLockup(painter, logo, year)
        text(painter, _("Who's my work bestie?"), QUESTION, theme.muted)
        text(painter, _("It's {0}.", [firstName(people[0])]), ANSWER, theme.ink)
        people.forEach((person, rank) => paintRow(painter, { person, avatar: avatars[rank], rank, share: person.count / people[0].count }))
    })
}

type Row = { person: RecapPerson; avatar: Avatar; rank: number; share: number }

/** One person: a bar as long as their share of the top count, then the rank, picture, name and count. */
function paintRow(painter: Painter, { person, avatar, rank, share }: Row) {
    const { context, theme } = painter
    const y = ROWS.top + rank * (ROWS.height + ROWS.gap)
    const top = rank === 0
    const line = (box: Pick<Box, "x" | "width">, size: number, weight: number): TextLine => ({ ...box, y, height: ROWS.height, size, weight, tracking: 0, ellipsis: true })
    const countRight = ROWS.x + ROWS.width - COUNT.right
    const nameX = ROWS.x + NAME.x
    paintBar(painter, y, share)
    text(painter, String(rank + 1), line({ x: ROWS.x + RANK.x, width: RANK.width }, RANK.size, 500), top ? theme.ink : theme.muted)
    paintAvatar(painter, avatar, { x: ROWS.x + AVATAR.x, y: y + (ROWS.height - AVATAR.size) / 2, width: AVATAR.size, height: AVATAR.size })
    text(painter, person.full_name, line({ x: nameX, width: countRight - COUNT.width - nameX }, NAME.size, top ? 600 : 500), theme.ink)
    context.save()
    context.textAlign = "right"
    text(painter, formatNumber(person.count), line({ x: countRight, width: COUNT.width }, COUNT.size, top ? 600 : 400), top ? theme.ink : theme.muted)
    context.restore()
}

/** The bar stops short of the count. A small share still shows the row's rounded start. */
function paintBar({ context, theme }: Painter, y: number, share: number) {
    const full = ROWS.width - COUNT.width - 2 * COUNT.right
    context.fillStyle = theme.tile
    context.beginPath()
    context.roundRect(ROWS.x, y, Math.max(full * share, AVATAR.x + AVATAR.size + 4), ROWS.height, ROWS.radius)
    context.fill()
}
