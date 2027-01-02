import { useCurrentCall } from "../hooks/useCurrentCall"
import { useOpenCallPanel } from "../hooks/useOpenCallPanel"
import { CallChipView } from "./CallChipView"
import { ChipOpener } from "./ChipOpener"

/** The chip of a channel header. It opens the panel beside that channel. */
export const PanelCallChip = ({ channelID }: { channelID: string }) => {
    const call = useCurrentCall()
    const openPanel = useOpenCallPanel(channelID)
    return (
        <CallChipView
            call={call}
            showChannel={call.channel.id !== channelID}
            large={false}
            opener={<ChipOpener onClick={openPanel} />}
        />
    )
}
