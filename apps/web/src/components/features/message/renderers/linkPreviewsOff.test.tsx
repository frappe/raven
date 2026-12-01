import { describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { FrappeContext, type FrappeConfig } from "frappe-react-sdk"
import { MessageLink } from "./LinkPreviewCard"
import { LinkPreviewsOff } from "./linkPreviewsOff"

// A reader who chose hover previews; the card's data isn't needed to see whether it's attached.
vi.mock("@raven/lib/hooks/useCurrentRavenUser", () => ({
    default: () => ({ myProfile: { link_previews: "Link Hover" } }),
}))
vi.mock("@stores/linkPreviews/useLinkPreview", () => ({ useLinkPreview: () => undefined }))

const link = <MessageLink href="https://example.com/page">page</MessageLink>

// The link reads the Frappe client to prefetch on hover; nothing is fetched while rendering.
const render = (node: ReactNode) =>
    renderToStaticMarkup(<FrappeContext.Provider value={{} as FrappeConfig}>{node}</FrappeContext.Provider>)

describe("MessageLink", () => {
    it("carries a hover preview in hover mode", () => {
        // HoverCardTrigger marks the anchor with its open state.
        expect(render(link)).toContain('data-state="closed"')
    })

    it("stays a plain link once the sender removed the message's preview", () => {
        const out = render(<LinkPreviewsOff value>{link}</LinkPreviewsOff>)
        expect(out).not.toContain("data-state")
        expect(out).toContain('href="https://example.com/page"')
    })
})
