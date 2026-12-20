import { useEffect, useRef, type CSSProperties, type RefObject } from "react"
import { Download, RotateCcw, Share } from "lucide-react"
import { toast } from "sonner"
import _ from "@lib/translate"
import { canShareFiles, downloadBlob, shareBlob } from "@lib/file"
import { useRecordRecapEvent } from "@hooks/useYearRecap"
import { Button } from "@components/ui/button"
import { formatNumber } from "../format"
import { FEW_MESSAGES } from "../sheets"
import type { RecapData, SheetProps } from "../types"
import { drawShareImage } from "./drawShareImage"
import { ShareCard } from "./ShareCard"

type FinaleSheetProps = SheetProps & { onReplay: () => void }

/** When the buttons arrive: after the card's entrance, which drawing the share image would stall. */
const ACTIONS_DELAY_MS = 1500

/** The last sheet: a thank-you, the year on one share card, and a way back to the start. */
export function FinaleSheet({ recap, frame, live, onReplay }: FinaleSheetProps) {
    const yours = recap.your_messages ?? 0
    const cardRef = useRef<HTMLDivElement>(null)
    // The desktop layout downloads the image. A phone, and the app on any screen, hands it to the share sheet.
    const shares = (frame === "phone" || !!import.meta.env.VITE_NATIVE) && canShareFiles()
    const share = useShareImage(cardRef, recap, live, shares)
    const ShareIcon = shares ? Share : Download
    return (
        <>
            <div className="copy">
                <h2 className={frame === "desktop" ? "title xl" : "title"} data-in="blur" style={{ "--d": "300ms" } as CSSProperties}>
                    {_("That was your {0}.", [String(recap.year)])}
                </h2>
                <p className="note" data-in="blur" style={{ "--d": "460ms" } as CSSProperties}>
                    {yours >= FEW_MESSAGES
                        ? _("Thanks for all {0} messages. See you next December.", [formatNumber(yours)])
                        : _("Thanks for being here. See you next December.")}
                </p>
                <div className="actions" data-in="rise" style={{ "--d": `${ACTIONS_DELAY_MS}ms` } as CSSProperties}>
                    <Button className="action-btn" onClick={share}>
                        <ShareIcon aria-hidden="true" />
                        {shares ? _("Share") : _("Download")}
                    </Button>
                    <Button className="action-btn" variant="outline" onClick={onReplay}>
                        <RotateCcw aria-hidden="true" />
                        {_("Watch again")}
                    </Button>
                </div>
            </div>
            <div className="figure">
                <ShareCard recap={recap} live={live} frame={frame} cardRef={cardRef} />
            </div>
        </>
    )
}

/**
 * Draws the share image once the card's entrance has played, so a tap hands a finished file to the share sheet:
 * Safari refuses a share that outlives the tap. A tap while one is in flight does nothing.
 */
function useShareImage(cardRef: RefObject<HTMLDivElement | null>, recap: RecapData, live: boolean, shares: boolean) {
    const image = useRef<Promise<Blob> | null>(null)
    const sharing = useRef(false)
    const recordEvent = useRecordRecapEvent()
    useEffect(() => {
        if (!live) return
        // The tap reports a failure; this only keeps it from going unhandled until then.
        const draw = () => cardRef.current && drawOnce(image, cardRef.current, recap).catch(() => {})
        const timer = setTimeout(draw, ACTIONS_DELAY_MS)
        return () => clearTimeout(timer)
    }, [cardRef, recap, live])
    return async () => {
        if (sharing.current || !cardRef.current) return
        sharing.current = true
        try {
            const result = await (shares ? shareBlob : saveBlob)(await drawOnce(image, cardRef.current, recap), `raven-recap-${recap.year}.png`)
            if (result === "downloaded") toast.success(_("Image downloaded"))
            if (result === "failed") toast.error(_("Couldn't share your recap. Try again."))
            else recordEvent(result)
        } catch {
            toast.error(_("Couldn't share your recap. Try again."))
        } finally {
            sharing.current = false
        }
    }
}

/** Downloads the image, and answers as `shareBlob` does. */
async function saveBlob(blob: Blob, fileName: string): Promise<"downloaded"> {
    downloadBlob(blob, fileName)
    return "downloaded"
}

/** The image, drawn once. A failed draw is dropped, so the next tap draws again. */
function drawOnce(image: RefObject<Promise<Blob> | null>, card: HTMLElement, recap: RecapData): Promise<Blob> {
    image.current ??= drawShareImage(card, recap).catch((error) => {
        image.current = null
        throw error
    })
    return image.current
}
