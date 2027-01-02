import { useIsMobile } from "@hooks/use-mobile"
import { useCallSpot } from "@stores/calls/callSpots"
import { PanelCallChip } from "./PanelCallChip"
import { PopoverCallChip } from "./PopoverCallChip"
import { SheetCallChip } from "./SheetCallChip"

/** The call in a channel or DM header. */
export const HeaderCallChip = ({ channelID }: { channelID: string }) => {
    useCallSpot()
    return useIsMobile() ? <SheetCallChip channelID={channelID} /> : <PanelCallChip channelID={channelID} />
}

/** The call in a place without a channel. */
export const DetachedCallChip = () => (useIsMobile() ? <SheetCallChip /> : <PopoverCallChip />)
