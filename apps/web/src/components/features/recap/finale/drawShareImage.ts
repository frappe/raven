import _ from "@lib/translate"
import { formatNumeral, numeralEms } from "../format"
import { drawSprite } from "../motion/pileDrawing"
import type { RecapData } from "../types"
import { cardRows, heroCaption } from "./cardContent"
import { CARD, shareLayout, type Box, type TextLine, type TileLayout } from "./shareLayout"
import { loadPictures, readTheme, type Avatar, type SharePictures, type ShareTheme } from "./sharePictures"

const WIDTH = 1080
const HEIGHT = 1920
const SCALE = WIDTH / CARD.width
const TILE_RADIUS = 10
const GLYPH_VIEW_BOX = 24
/** drawSprite draws a glyph at 1.72 radii; this radius makes it the tile's 1.1em face. */
const FACE_RADIUS = 1 / 1.72
const ELLIPSIS = "…"
/** The avatar's initial, as the recap's avatar fallback sets it. */
const INITIAL_SIZE = 0.4
const INITIAL_WEIGHT = 500

type Painter = { context: CanvasRenderingContext2D; theme: ShareTheme; pictures: SharePictures }

/** The finale's share card as a flat 1080×1920 PNG in the theme on screen; rejects when the canvas makes no image. */
export async function drawShareImage(card: HTMLElement, recap: RecapData): Promise<Blob> {
    const theme = readTheme(card)
    const [pictures] = await Promise.all([loadPictures(card, recap), loadFonts(theme.fontFamily)])
    const canvas = document.createElement("canvas")
    canvas.width = WIDTH
    canvas.height = HEIGHT
    const context = canvas.getContext("2d")
    if (!context) throw new Error("No canvas context")
    context.scale(SCALE, SCALE)
    paint({ context, theme, pictures }, recap)
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"))
}

/** Every weight the card sets, so no text falls back to another font. */
function loadFonts(fontFamily: string) {
    return Promise.all([400, 420, 500, 600].map((weight) => document.fonts.load(`${weight} 16px ${fontFamily}`))).catch(() => undefined)
}

function paint(painter: Painter, recap: RecapData) {
    const { context, theme, pictures } = painter
    const yours = recap.your_messages ?? 0
    const layout = shareLayout(cardRows(recap), numeralEms(yours))
    context.fillStyle = theme.card
    context.fillRect(0, 0, CARD.width, CARD.height)
    const { logo, name, yearGap, yearWeight } = layout.lockup
    if (pictures.logo) context.drawImage(pictures.logo, logo.x, logo.y, logo.width, logo.height)
    const nameWidth = text(painter, _("Raven"), name, theme.ink)
    text(painter, String(recap.year), { ...name, x: name.x + nameWidth + yearGap, weight: yearWeight }, theme.muted)
    text(painter, formatNumeral(yours), layout.numeral, theme.ink)
    text(painter, heroCaption(yours), layout.caption, theme.ink)
    for (const tile of layout.tiles) paintTile(painter, tile)
}

function paintTile(painter: Painter, layout: TileLayout) {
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

/**
 * Draws a line set in its line box as CSS sets it, cut with an ellipsis where the line says so; returns its width.
 * Text is set at the image's pixel size: a small font scaled up loses its spacing.
 */
function text({ context, theme }: Painter, value: string, line: TextLine, color: string): number {
    context.save()
    context.scale(1 / SCALE, 1 / SCALE)
    const size = line.size * SCALE
    const tracking = line.tracking * size
    context.font = `${line.weight} ${size}px ${theme.fontFamily}`
    if ("letterSpacing" in context) context.letterSpacing = line.tabular ? "0px" : `${tracking}px`
    const shown = line.ellipsis ? fitted(context, value, line.width * SCALE) : value
    const metrics = context.measureText(shown)
    const baseline = baselineIn(line, metrics)
    context.fillStyle = color
    let width = metrics.width
    if (line.tabular) width = tabular(context, shown, line.x * SCALE, baseline, tracking)
    else context.fillText(shown, line.x * SCALE, baseline)
    context.restore()
    return width / SCALE
}

/** The baseline that centres the font's own box in the line box, in pixels. */
function baselineIn(line: TextLine, { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent }: TextMetrics): number {
    return line.y * SCALE + (line.height * SCALE - ascent - descent) / 2 + ascent
}

/** Digits each centred in the width of a zero, as tabular figures sit; the canvas has no font features. */
function tabular(context: CanvasRenderingContext2D, value: string, x: number, baseline: number, tracking: number): number {
    const figure = context.measureText("0").width
    let left = x
    for (const character of value) {
        const width = context.measureText(character).width
        const cell = /\d/.test(character) ? figure : width
        context.fillText(character, left + (cell - width) / 2, baseline)
        left += cell + tracking
    }
    return left - x
}

/** The longest start of `value` that fits `width` with an ellipsis after it. */
function fitted(context: CanvasRenderingContext2D, value: string, width: number): string {
    if (context.measureText(value).width <= width) return value
    const characters = [...value]
    while (characters.length > 0 && context.measureText(characters.join("") + ELLIPSIS).width > width) characters.pop()
    return characters.join("").trimEnd() + ELLIPSIS
}

function paintAvatar(painter: Painter, avatar: Avatar, box: Box) {
    const { context } = painter
    const radius = box.width / 2
    context.save()
    context.beginPath()
    context.arc(box.x + radius, box.y + radius, radius, 0, Math.PI * 2)
    context.clip()
    if ("image" in avatar) {
        drawFitted(context, avatar.image, box, Math.max)
    } else {
        context.fillStyle = avatar.background
        context.fillRect(box.x, box.y, box.width, box.height)
        context.textAlign = "center"
        const line = { ...box, x: box.x + radius, size: box.width * INITIAL_SIZE, weight: INITIAL_WEIGHT, tracking: 0, ellipsis: false }
        text(painter, avatar.initial, line, avatar.color)
    }
    context.restore()
}

/** The channel mark from the path on the card, filled in the ink. */
function paintGlyph({ context, theme, pictures }: Painter, box: Box) {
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

/** Draws a picture centred on the box, covering it (`Math.max`) or contained in it (`Math.min`). */
function drawFitted(context: CanvasRenderingContext2D, image: ImageBitmap, box: Box, fit: typeof Math.max) {
    const scale = fit(box.width / image.width, box.height / image.height)
    const width = image.width * scale
    const height = image.height * scale
    context.drawImage(image, box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height)
}
