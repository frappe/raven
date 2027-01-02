import { useIsMobile } from "@hooks/use-mobile"
import { useIsInCall, useJoinCall } from "@stores/calls/useCallSession"
import { useLiveCall } from "@stores/calls/useLiveCall"
import { CallButtonView } from "./CallButtonView"
import { HeaderCallChip } from "./chip/HeaderCallChip"
import { useCallView } from "./hooks/useCallView"
import { useCanCall } from "./hooks/useCanCall"

/** Calls in a channel or DM header: the call you are in, or a button to start or join one. */
export const HeaderCall = ({ channelID }: { channelID: string }) => {
    const inCall = useIsInCall()
    const view = useCallView(channelID)
    const canCall = useCanCall(channelID)

    if (view === "chip") return <HeaderCallChip channelID={channelID} />
    return !inCall && canCall ? <CallButton channelID={channelID} /> : null
}

const CallButton = ({ channelID }: { channelID: string }) => {
    const liveCall = useLiveCall(channelID)
    const join = useJoinCall(channelID)
    const isMobile = useIsMobile()
    const people = new Set(liveCall?.participants.map((participant) => participant.user)).size
    return <CallButtonView people={people} large={isMobile} onJoin={join} />
}
