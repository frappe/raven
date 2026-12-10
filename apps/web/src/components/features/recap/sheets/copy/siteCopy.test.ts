import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { siteAside } from "./siteCopy"

beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

/** Every provider raven/links.py names: the PROVIDER_DOMAINS keys plus Frappe Meet. */
const PROVIDERS = [
    "YouTube Music", "YouTube", "Spotify", "Apple Music", "Apple Podcasts", "SoundCloud", "Loom", "Vimeo", "Reddit",
    "X", "GitHub", "Hacker News", "Figma", "Wikipedia", "Google Meet", "Zoom", "Frappe", "Frappe Meet",
]

describe("siteAside", () => {
    it.each(PROVIDERS)("has an aside for %s", (provider) => {
        expect(siteAside(provider)).not.toBe("")
    })
    it("has none for an unknown provider or the site itself", () => {
        expect(siteAside("Other")).toBe("")
        expect(siteAside("Site Document Link")).toBe("")
    })
})
