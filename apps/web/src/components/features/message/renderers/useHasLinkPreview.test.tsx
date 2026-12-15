import { beforeAll, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { linkPreviewStore, type LinkPreviewData } from "@stores/linkPreviews/store"
import { useHasLinkPreview } from "./LinkPreview"

const Probe = ({ links }: { links?: string }) => <>{String(useHasLinkPreview(links))}</>
const hasPreview = (links?: string) => renderToStaticMarkup(<Probe links={links} />) === "true"

const ARTICLE = "https://example.com/article"
const NOTHING = "https://example.com/nothing"
const VIDEO = "https://www.youtube.com/watch?v=abcdefghijk"

describe("useHasLinkPreview", () => {
    beforeAll(() => {
        // The embed check reads the blocked-domain list from boot.
        vi.stubGlobal("window", { frappe: { boot: {} }, location: { origin: "https://site.test" } })
        linkPreviewStore.seed({
            [ARTICLE]: { status: "Fetched", title: "An article" } as LinkPreviewData,
            [NOTHING]: null,
        })
    })

    it("is false for a message with no links", () => {
        expect(hasPreview(undefined)).toBe(false)
    })

    it("is false when the server has nothing for the link", () => {
        expect(hasPreview(NOTHING)).toBe(false)
    })

    it("is false while the link's preview is not known", () => {
        expect(hasPreview("https://example.com/never-asked")).toBe(false)
    })

    it("is true for a fetched preview, on any of the links", () => {
        expect(hasPreview(ARTICLE)).toBe(true)
        expect(hasPreview(`${NOTHING}\n${ARTICLE}`)).toBe(true)
    })

    it("is true when the first link has an embed, which needs no fetch", () => {
        expect(hasPreview(VIDEO)).toBe(true)
    })

    it("counts an embed for the first link only", () => {
        expect(hasPreview(`${NOTHING}\n${VIDEO}`)).toBe(false)
    })
})
