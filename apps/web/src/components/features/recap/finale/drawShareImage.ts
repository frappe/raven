import { formatNumeral, numeralEms } from "../format"
import { drawSprite } from "../motion/pileDrawing"
import type { RecapData } from "../types"
import { cardRows, heroCaption } from "./cardContent"
import { drawFitted, drawPng, loadFonts, paintAvatar, paintLockup, SCALE, text, type Painter } from "./painter"
import { CARD, shareLayout, type Box, type TileLayout } from "./shareLayout"
import { loadPictures, readTheme, type SharePictures } from "./sharePictures"

const TILE_RADIUS = 10
const GLYPH_VIEW_BOX = 24
/** drawSprite draws a glyph at 1.72 radii; this radius makes it the tile's 1.1em face. */
const FACE_RADIUS = 1 / 1.72

type CardPainter = Painter & { pictures: SharePictures }

/** The finale's share card as a flat 1080×1920 PNG in the theme on screen; rejects when the canvas makes no image. */
export async function drawShareImage(card: HTMLElement, recap: RecapData): Promise<Blob> {
    const theme = readTheme(card)
    const [pictures] = await Promise.all([loadPictures(card, recap), loadFonts(theme.fontFamily)])
    return drawPng(CARD.height, (context) => paint({ context, theme, pictures }, recap))
}

function paint(painter: CardPainter, recap: RecapData) {
    const { context, theme, pictures } = painter
    const yours = recap.your_messages ?? 0
    const layout = shareLayout(cardRows(recap), numeralEms(yours))
    context.fillStyle = theme.card
    context.fillRect(0, 0, CARD.width, CARD.height)
    paintLockup(painter, pictures.logo, recap.year)
    text(painter, formatNumeral(yours), layout.numeral, theme.ink)
    text(painter, heroCaption(yours), layout.caption, theme.ink)
    for (const tile of layout.tiles) paintTile(painter, tile)
}

function paintTile(painter: CardPainter, layout: TileLayout) {
    const { context, theme } = painter
    const { tile, mark } = layout
    context.fillStyle = theme.tile
    context.beginPath()
    context.roundRect(layout.x, layout.y, layout.width, layout.height, TILE_RADIUS)
    context.fill()
    if (mark && tile.person && painter.pictures.avatar) paintAvatar(painter, painter.pictures.avatar, mark)
    if (mark && tile.channel) paintGlyph(painter, mark)
    text(painter, tile.value, layout.value, theme.ink)
    text(painter, tile.label, layout.label, theme.muted)
    tile.reactions?.forEach(({ emoji, is_custom }, index) => paintFace(painter, is_custom ? painter.pictures.emoji.get(emoji) : emoji, layout.faces[index]))
}

/** The channel mark from the path on the card, filled in the ink. */
function paintGlyph({ context, theme, pictures }: CardPainter, box: Box) {
    if (!pictures.glyph) return
    context.save()
    context.translate(box.x, box.y)
    context.scale(box.width / GLYPH_VIEW_BOX, box.height / GLYPH_VIEW_BOX)
    context.fillStyle = theme.ink
    context.fill(pictures.glyph)
    context.restore()
}

/** A standard emoji through the pile's sprite, which centres it on iOS; a custom one contained in its box. */
function paintFace({ context, theme }: Painter, face: string | ImageBitmap | undefined, box: Box) {
    if (!face) return
    if (typeof face === "string") {
        const sprite = drawSprite(face, box.width * FACE_RADIUS, SCALE, theme.fontFamily, theme.ink)
        const side = sprite.width / SCALE
        context.drawImage(sprite, box.x + (box.width - side) / 2, box.y + (box.height - side) / 2, side, side)
        return
    }
    drawFitted(context, face, box, Math.min)
}
