import { useAtom } from "jotai"
import { XIcon } from "lucide-react"
import { Button } from "@components/ui/button"
import { pickPreview } from "@lib/klipy"
import _ from "@lib/translate"
import { stagedGifAtom } from "@utils/channelAtoms"

/** The picked GIF, shown in the composer until the message is sent or the GIF is removed. */
export const StagedGifBanner = ({ channelID }: { channelID: string }) => {
    const [staged, setStaged] = useAtom(stagedGifAtom(channelID))
    const media = staged && pickPreview(staged.gif)
    if (!media) return null

    return (
        // Lines up with the file and document chips. The top padding leaves room for the button.
        <div className="px-2 pt-2 pb-2 md:pb-0">
            <div className="relative w-fit">
                <img
                    src={media.url}
                    alt={staged.gif.title || _("GIF")}
                    decoding="async"
                    className="h-24 max-w-64 rounded-md bg-surface-gray-2 object-cover"
                    style={{ aspectRatio: `${media.width} / ${media.height}` }}
                />
                {/* Sits on the GIF's corner, half outside it, so it shows on any GIF. */}
                <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    isIconButton
                    title={_("Remove GIF")}
                    aria-label={_("Remove GIF")}
                    onClick={() => setStaged(null)}
                    className="absolute -top-1.5 -end-1.5 rounded-full"
                >
                    <XIcon />
                </Button>
            </div>
        </div>
    )
}
