import { fetchBlob } from "@lib/file"
import { generateAvatarColor, getInitials } from "@components/features/message/UserAvatar"
import type { RecapData, RecapPerson } from "../types"

/** The card's colours as the viewer sees them, resolved to values a canvas takes. */
export type ShareTheme = { card: string; tile: string; ink: string; muted: string; fontFamily: string }
/** A person's picture, or their initial on their avatar colour when there is none. */
export type Avatar = { image: ImageBitmap } | { initial: string; background: string; color: string }
/** What the image draws that is not text: the logo, the channel mark's path, the avatar and custom emoji, by path. */
export type SharePictures = { logo?: HTMLImageElement; glyph?: Path2D; avatar?: Avatar; emoji: Map<string, ImageBitmap> }

/** Reads the card's colour tokens and font from the on-screen card. */
export function readTheme(card: HTMLElement): ShareTheme {
    const [cardColor, tile, ink, muted] = resolveStyles(card, ["--card", "--card-2", "--card-ink", "--card-muted"].map((token) => ({ color: `var(${token})` })))
    return { card: cardColor.color, tile: tile.color, ink: ink.color, muted: muted.color, fontFamily: getComputedStyle(card).fontFamily }
}

/** Fetches and decodes what the image needs from the site, and takes the logo and channel mark already on the card. */
export async function loadPictures(card: HTMLElement, recap: RecapData): Promise<SharePictures> {
    const logo = card.querySelector<HTMLImageElement>(".lockup img") ?? undefined
    const path = card.querySelector(".tile-glyph path")?.getAttribute("d")
    const person = recap.people?.[0]
    const custom = (recap.most_reacted?.reactions ?? []).filter((reaction) => reaction.is_custom).map((reaction) => reaction.emoji)
    const [avatar, emoji] = await Promise.all([
        person ? loadAvatar(card, person) : undefined,
        Promise.all(custom.map(async (src) => [src, await loadBitmap(src)] as const)),
        logo?.decode().catch(() => undefined),
    ])
    const loaded = emoji.filter((entry): entry is readonly [string, ImageBitmap] => entry[1] !== null)
    return { logo: logo?.naturalWidth ? logo : undefined, glyph: path ? new Path2D(path) : undefined, avatar, emoji: new Map(loaded) }
}

/** The person's picture from the site, or their initial on their avatar colour. */
export async function loadAvatar(card: HTMLElement, person: RecapPerson): Promise<Avatar> {
    const image = person.image ? await loadBitmap(person.image) : null
    if (image) return { image }
    const name = person.full_name || person.user
    const [style] = resolveStyles(card, [{ className: generateAvatarColor(name) }])
    return { initial: getInitials(name), background: style.background, color: style.color }
}

/** A site picture drawn from its blob, so the canvas stays exportable; null when it cannot be fetched or decoded. */
async function loadBitmap(path: string): Promise<ImageBitmap | null> {
    const blob = await fetchBlob(path)
    return blob ? createImageBitmap(blob).catch(() => null) : null
}

/** Computed colours of throwaway elements inside the card, each styled by a class or an inline colour. */
function resolveStyles(card: HTMLElement, styles: { className?: string; color?: string }[]): { color: string; background: string }[] {
    return styles.map(({ className, color }) => {
        const probe = document.createElement("span")
        if (className) probe.className = className
        if (color) probe.style.color = color
        card.append(probe)
        const computed = getComputedStyle(probe)
        const resolved = { color: computed.color, background: computed.backgroundColor }
        probe.remove()
        return resolved
    })
}
