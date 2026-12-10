import { siteUrl } from "@lib/site"
import type { RecapReaction } from "../types"
import type { Box, Circle } from "./pile"
import type { Spout } from "./pileRun"

/** Loads each custom reaction's image into `images`, by path; resolves once all have loaded or failed. */
export function loadImages(reactions: RecapReaction[], images: Map<string, HTMLImageElement>): Promise<unknown> {
    const loads = reactions.filter((reaction) => reaction.is_custom).map((reaction) => {
        const image = new Image()
        image.src = siteUrl(reaction.emoji)
        images.set(reaction.emoji, image)
        return image.decode().catch(() => undefined)
    })
    return Promise.all(loads)
}

/** A sprite is this many of the largest circle's radii across; a glyph is drawn at this size and nudged down to sit centred. */
const SPRITE_SCALE = 2.5
const GLYPH_SCALE = 1.72
const GLYPH_DROP = 0.12

/** One reaction drawn once, a little larger than its circle, to stamp onto the pile; a glyph from a monochrome font takes `color`. */
export function drawSprite(face: string | HTMLImageElement, radius: number, ratio: number, fontFamily: string, color: string): HTMLCanvasElement {
    const sprite = document.createElement("canvas")
    const side = Math.ceil(radius * SPRITE_SCALE * ratio)
    sprite.width = sprite.height = side
    const context = sprite.getContext("2d")
    if (!context) return sprite
    if (typeof face === "string") {
        context.font = `${radius * GLYPH_SCALE * ratio}px ${fontFamily}`
        // iOS 26 puts centre-aligned ❤️ and joined emoji off centre, so the glyph is centred from its measured width.
        context.textAlign = "left"
        context.textBaseline = "middle"
        context.fillStyle = color
        context.fillText(face, (side - context.measureText(face).width) / 2, side / 2 + radius * GLYPH_DROP * ratio)
    } else if (face.naturalWidth && face.naturalHeight) {
        const scale = (radius * 2 * ratio) / Math.max(face.naturalWidth, face.naturalHeight)
        const width = face.naturalWidth * scale
        const height = face.naturalHeight * scale
        context.drawImage(face, (side - width) / 2, (side - height) / 2, width, height)
    }
    return sprite
}

/** Clears the canvas and stamps each circle's sprite, scaled to its radius and turned to its angle. */
export function drawPile(context: CanvasRenderingContext2D, circles: Circle[], sprites: HTMLCanvasElement[], radius: number, ratio: number) {
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, context.canvas.width, context.canvas.height)
    for (const circle of circles) {
        const sprite = sprites[circle.kind]
        const scale = circle.r / radius
        const cos = Math.cos(circle.angle) * scale
        const sin = Math.sin(circle.angle) * scale
        context.setTransform(cos, sin, -sin, cos, circle.x * ratio, circle.y * ratio)
        context.drawImage(sprite, -sprite.width / 2, -sprite.height / 2)
    }
    context.setTransform(1, 0, 0, 1, 0, 0)
}

/**
 * Where each badge's circles come out, all along the bottom of the badge block so none starts inside a wrapped row,
 * and the block itself, which circles cannot rise into. In the ancestor's layout coordinates: transforms do not move them.
 */
export function badgeSpouts(badges: HTMLElement[], ancestor: Element | null): { spouts: Spout[]; block: Box } {
    const boxes = badges.map((badge) => layoutBox(badge, ancestor))
    const block = {
        left: Math.min(...boxes.map((box) => box.left)),
        top: Math.min(...boxes.map((box) => box.top)),
        right: Math.max(...boxes.map((box) => box.right)),
        bottom: Math.max(...boxes.map((box) => box.bottom)),
    }
    const spouts = boxes.map((box) => ({ x: (box.left + box.right) / 2, y: block.bottom, width: box.right - box.left }))
    return { spouts, block }
}

function layoutBox(element: HTMLElement, ancestor: Element | null): Box {
    let left = 0
    let top = 0
    for (let node: Element | null = element; node instanceof HTMLElement && node !== ancestor; node = node.offsetParent) {
        left += node.offsetLeft
        top += node.offsetTop
    }
    return { left, top, right: left + element.offsetWidth, bottom: top + element.offsetHeight }
}
