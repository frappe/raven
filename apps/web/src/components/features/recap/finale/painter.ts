import _ from "@lib/translate"
import { CARD, lockupLayout, type Box, type TextLine } from "./shareLayout"
import type { Avatar, ShareTheme } from "./sharePictures"

/** Every recap picture is this wide. Its layout is in card units, 224 to the width. */
const WIDTH = 1080
export const SCALE = WIDTH / CARD.width
const ELLIPSIS = "…"
/** The avatar's initial, as the recap's avatar fallback sets it. */
const INITIAL_SIZE = 0.4
const INITIAL_WEIGHT = 500

export type Painter = { context: CanvasRenderingContext2D; theme: ShareTheme }

/** A flat PNG `height` card units tall. `paint` draws it in card units. Rejects when the canvas makes no image. */
export function drawPng(height: number, paint: (context: CanvasRenderingContext2D) => void): Promise<Blob> {
    const canvas = document.createElement("canvas")
    canvas.width = WIDTH
    canvas.height = Math.round(height * SCALE)
    const context = canvas.getContext("2d")
    if (!context) return Promise.reject(new Error("No canvas context"))
    context.scale(SCALE, SCALE)
    paint(context)
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"))
}

/** Every weight the card sets, so no text falls back to another font. */
export function loadFonts(fontFamily: string) {
    return Promise.all([400, 420, 500, 600].map((weight) => document.fonts.load(`${weight} 16px ${fontFamily}`))).catch(() => undefined)
}

/** The Raven mark, the name and the year, as the top of every recap picture. */
export function paintLockup(painter: Painter, logo: HTMLImageElement | undefined, year: number) {
    const { logo: box, name, yearGap, yearWeight } = lockupLayout()
    if (logo) painter.context.drawImage(logo, box.x, box.y, box.width, box.height)
    const nameWidth = text(painter, _("Raven"), name, painter.theme.ink)
    text(painter, String(year), { ...name, x: name.x + nameWidth + yearGap, weight: yearWeight }, painter.theme.muted)
}

/**
 * Draws a line set in its line box as CSS sets it, cut with an ellipsis where the line says so; returns its width.
 * Text is set at the image's pixel size: a small font scaled up loses its spacing.
 */
export function text({ context, theme }: Painter, value: string, line: TextLine, color: string): number {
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

export function paintAvatar(painter: Painter, avatar: Avatar, box: Box) {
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

/** Draws a picture centred on the box, covering it (`Math.max`) or contained in it (`Math.min`). */
export function drawFitted(context: CanvasRenderingContext2D, image: ImageBitmap, box: Box, fit: typeof Math.max) {
    const scale = fit(box.width / image.width, box.height / image.height)
    const width = image.width * scale
    const height = image.height * scale
    context.drawImage(image, box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height)
}
