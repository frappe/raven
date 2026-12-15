import { describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { FrappeContext, type FrappeConfig } from "frappe-react-sdk"
import type { Message } from "@raven/types/common/Message"
import { MessageLink } from "./LinkPreviewCard"
import { LinkPreviewsOff } from "./linkPreviewsOff"
import { EditableMessageBody } from "./MessageContent"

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

describe("EditableMessageBody", () => {
    const body = (fields: Partial<Message>) => {
        const message = {
            name: "m1",
            channel_id: "c1",
            message_type: "Text",
            text: '<p><a href="https://example.com/page">page</a></p>',
            ...fields,
        } as Message
        return render(<EditableMessageBody message={message} />)
    }

    it("keeps hover previews when the message says its preview is on", () => {
        expect(body({ hide_link_preview: 0 })).toContain('data-state="closed"')
    })

    it("drops them once the sender removed the preview", () => {
        expect(body({ hide_link_preview: 1 })).not.toContain("data-state")
    })

    it("drops them for a message loaded without the field", () => {
        // Search results do not carry it, so we cannot tell whether the preview was removed.
        expect(body({})).not.toContain("data-state")
    })
})
