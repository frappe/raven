import { useContext } from "react"
import { useIsMobile } from "@hooks/use-mobile"
import { CurrentChannelContext } from "@hooks/useCurrentChannelID"
import { useCallSpot } from "@stores/calls/callSpots"
import { useIsInCall } from "@stores/calls/useCallSession"
import { DetachedCallChip } from "./HeaderCallChip"

/** The call in a thread's header, when no channel header is visible beside the thread. */
export const ThreadCallChip = () => {
    const besideChannel = useContext(CurrentChannelContext) !== null
    const isMobile = useIsMobile()
    const inCall = useIsInCall()
    return inCall && (isMobile || !besideChannel) ? <ThreadChip /> : null
}

const ThreadChip = () => {
    useCallSpot()
    return <DetachedCallChip />
}
