import _ from "@lib/translate"
import { cn } from "@lib/utils"

/** Link to the KLIPY Partner Panel, where a site gets its API key. */
export const KlipyPartnerPanelLink = ({ className }: { className?: string }) => (
    <a href="https://partner.klipy.com" target="_blank" rel="noreferrer" className={cn("text-ink-blue-link", className)}>
        {_("KLIPY Partner Panel")}
    </a>
)
