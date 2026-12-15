import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip"
import { useIsMobile } from "@hooks/use-mobile"
import { contactHref } from "@lib/contact"
import _ from "@lib/translate"
import { cn } from "@lib/utils"

/** Copies a value and says whether it worked. */
const useCopyValue = (value: string) => {
    const [, copy] = useCopyToClipboard()
    return () =>
        void copy(value).then((copied) =>
            copied ? toast.success(_("Copied to clipboard")) : toast.error(_("Failed to copy to clipboard")),
        )
}

type ContactValueProps = {
    kind: "phone" | "email"
    value: string
    className?: string
}

/**
 * A contact's phone number or email. On a phone it is a link that calls or writes.
 * On desktop a click copies it, as in the profile drawer.
 */
export const ContactValue = ({ kind, value, className }: ContactValueProps) => {
    const isMobile = useIsMobile()
    const copyValue = useCopyValue(value)

    if (isMobile) {
        return (
            <a href={contactHref(kind, value)} dir="ltr" className={className}>
                {value}
            </a>
        )
    }
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button type="button" dir="ltr" onClick={copyValue} className={cn("cursor-pointer text-start", className)}>
                    {value}
                </button>
            </TooltipTrigger>
            <TooltipContent>{_("Click to copy")}</TooltipContent>
        </Tooltip>
    )
}
