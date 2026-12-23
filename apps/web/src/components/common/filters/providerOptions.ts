import { Globe2Icon, LaptopIcon, type LucideIcon } from 'lucide-react'
import { BRAND, type BrandSpec } from '@components/features/message/renderers/BrandIcons'
import _ from '@lib/translate'

export type ProviderOption = {
    /** The option id IS the server's provider name (Raven Message Links.provider). */
    id: string
    label: string
    brand?: BrandSpec
    icon?: LucideIcon
}

/**
 * One option per provider, each with its own logo, grouped under category
 * headers. No merged options: filtering YouTube Music apart from YouTube
 * (or one meeting app apart from another) is the point of the filter.
 * Read by ProviderFilter, the mobile filter sheet (as chip groups) and the active-filter
 * badges. Called at render, so labels translate after boot; brand names stay as they are.
 */
export const providerCategories = (): Array<{ label: string; options: ProviderOption[] }> => [
    {
        label: _('Media'),
        options: [
            { id: 'YouTube', label: 'YouTube', brand: BRAND.youtube },
            { id: 'YouTube Music', label: 'YouTube Music', brand: BRAND.youtubeMusic },
            { id: 'Spotify', label: 'Spotify', brand: BRAND.spotify },
            { id: 'Apple Music', label: 'Apple Music', brand: BRAND.appleMusic },
            { id: 'Apple Podcasts', label: 'Apple Podcasts', brand: BRAND.applePodcasts },
            { id: 'SoundCloud', label: 'SoundCloud', brand: BRAND.soundcloud },
            { id: 'Vimeo', label: 'Vimeo', brand: BRAND.vimeo },
            { id: 'Loom', label: 'Loom', brand: BRAND.loom },
        ],
    },
    {
        label: _('Social'),
        options: [
            { id: 'X', label: 'X', brand: BRAND.x },
            { id: 'Reddit', label: 'Reddit', brand: BRAND.reddit },
            { id: 'Hacker News', label: 'Hacker News', brand: BRAND.hackerNews },
        ],
    },
    {
        label: _('Sites'),
        options: [
            { id: 'Frappe', label: 'Frappe', brand: BRAND.frappe },
            { id: 'GitHub', label: 'GitHub', brand: BRAND.github },
            { id: 'Figma', label: 'Figma', brand: BRAND.figma },
            { id: 'Wikipedia', label: 'Wikipedia', brand: BRAND.wikipedia },
            { id: 'Other', label: _('Other sites'), icon: Globe2Icon },
        ],
    },
    {
        label: _('Meetings'),
        options: [
            { id: 'Frappe Meet', label: 'Frappe Meet', brand: BRAND.frappeMeet },
            { id: 'Google Meet', label: 'Google Meet', brand: BRAND.googleMeet },
            { id: 'Zoom', label: 'Zoom', brand: BRAND.zoom },
        ],
    },
    {
        label: _('Maps'),
        options: [
            { id: 'Google Maps', label: 'Google Maps', brand: BRAND.googleMaps },
            { id: 'Apple Maps', label: 'Apple Maps', brand: BRAND.appleMaps },
        ],
    },
    {
        label: _('Workspace'),
        options: [
            { id: 'Raven Link', label: 'Raven', brand: BRAND.raven },
            { id: 'Site Document Link', label: _('This site'), icon: LaptopIcon },
        ],
    },
]

/** Flat option list — the active-filter badge reads glyphs from here. */
export const allProviderOptions = () => providerCategories().flatMap((category) => category.options)

/**
 * Selection as stable, readable names — same rule as formatFileTypeNames.
 * `maxNamed` caps the list: past it the tail becomes "and N more", for
 * surfaces (the badge row) where six names would wrap into a paragraph.
 */
export const formatProviderNames = (ids: string[], maxNamed?: number): string => {
    const names = allProviderOptions()
        .filter((option) => ids.includes(option.id))
        .map((option) => option.label)
    if (maxNamed && names.length > maxNamed) {
        return _('{0} and {1} more', [names.slice(0, maxNamed).join(', '), String(names.length - maxNamed)])
    }
    return names.join(', ')
}
