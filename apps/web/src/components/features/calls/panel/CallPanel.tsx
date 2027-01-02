import { PanelRight } from "lucide-react"
import { useSetAtom } from "jotai"
import { Button } from "@components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip"
import _ from "@lib/translate"
import { callPanelOpenAtom } from "@stores/calls/callPanelPreference"
import { useCallSpot } from "@stores/calls/callSpots"
import { useCurrentCall } from "../hooks/useCurrentCall"
import { CallDetails } from "./CallDetails"

/** The current call beside a channel, in the place of the channel's drawers. */
export const CallPanel = () => {
    useCallSpot()
    const call = useCurrentCall()
    const setOpen = useSetAtom(callPanelOpenAtom)
    return <CallDetails call={call} action={<CollapseButton onClick={() => setOpen(false)} />} />
}

const CollapseButton = ({ onClick }: { onClick: () => void }) => (
    <Tooltip>
        <TooltipTrigger asChild>
            <Button variant="ghost" size="sm" isIconButton onClick={onClick} aria-label={_("Collapse the call panel")}>
                <PanelRight className="rtl:-scale-x-100" />
            </Button>
        </TooltipTrigger>
        <TooltipContent>{_("Collapse")}</TooltipContent>
    </Tooltip>
)
