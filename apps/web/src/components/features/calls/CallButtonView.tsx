import { Headphones } from "lucide-react"
import { Button } from "@components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip"
import _ from "@lib/translate"

interface CallButtonViewProps {
    /** How many people are in the call right now. */
    people: number
    /** Touch-sized buttons. */
    large: boolean
    onJoin: () => void
}

export const CallButtonView = ({ people, large, onJoin }: CallButtonViewProps) => {
    const size = large ? "md" : "sm"

    if (people > 0) {
        return (
            <div className="flex items-center gap-1">
                <span className="hidden items-center gap-1.5 whitespace-nowrap px-1.5 text-sm text-ink-green-8 @md:flex">
                    <Headphones className="size-4 shrink-0" aria-hidden="true" />
                    {_("{0} in the call", [String(people)])}
                </span>
                <Button variant="subtle" size={size} onClick={onJoin} aria-label={_("Join the call")}>
                    <Headphones className="@md:hidden" />
                    {_("Join")}
                </Button>
            </div>
        )
    }
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button variant="ghost" size={size} isIconButton onClick={onJoin} aria-label={_("Start a call")}>
                    <Headphones className="size-4.5 md:size-4" />
                </Button>
            </TooltipTrigger>
            <TooltipContent>{_("Start a call")}</TooltipContent>
        </Tooltip>
    )
}
