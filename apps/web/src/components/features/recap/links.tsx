import type { CSSProperties, ReactNode } from "react"
import { useSetAtom } from "jotai"
import { siteBaseName, siteOrigin } from "@lib/site"
import { getFileName } from "@raven/lib/utils/operations"
import { attachmentPreviewAtom, type Attachment } from "@utils/attachmentPreview"
import type { Frame, RecapImage } from "./types"

const appUrl = (path: string) => `${siteOrigin()}${siteBaseName() ? `/${siteBaseName()}` : ""}${path}`

/** Opens the thread beside the list of threads. */
export const threadUrl = (thread: string) => appUrl(`/threads/${encodeURIComponent(thread)}`)

/** The app's message link. It finds the message in its channel, direct message or thread. */
export const messageUrl = (message: string) => appUrl(`/message/${encodeURIComponent(message)}`)

type OpensProps = { href?: string; frame: Frame; className: string; style?: CSSProperties; role?: string; "data-in"?: string; children: ReactNode }

/**
 * A card or row that opens `href` in a new tab. On a phone it is not a link,
 * so scrolling through the recap never opens anything.
 */
export function Opens({ href, frame, role, children, ...box }: OpensProps) {
    if (!href || frame === "phone") return <div role={role} {...box}>{children}</div>
    return <a {...box} href={href} target="_blank" rel="noreferrer">{children}</a>
}

/**
 * Opens the pictures in the app's media viewer, starting at the one clicked.
 * Only on desktop: on a phone a scroll must not open anything. A recap stored before the
 * pictures carried their sender and time has nothing for the viewer's header, so it gives null.
 */
export function useOpenPictures(pictures: RecapImage[], frame: Frame): ((index: number) => void) | null {
    const setPreview = useSetAtom(attachmentPreviewAtom)
    if (frame === "phone" || pictures.some((picture) => !picture.owner || !picture.creation)) return null
    return (index) => setPreview({ attachments: pictures.map(toAttachment), index })
}

function toAttachment({ message, file, owner = "", creation = "" }: RecapImage): Attachment {
    return { id: message, fileName: getFileName(file), fileUrl: new URL(file, siteOrigin()).href, kind: "image", owner, creation }
}
