import { useAtomValue } from "jotai"
import { useLocation } from "react-router-dom"
import { useIsMobile } from "@hooks/use-mobile"
import { callPanelOpenAtom } from "@stores/calls/callPanelPreference"
import { callViewFor, type CallView } from "@stores/calls/callView"
import { useIsInCall } from "@stores/calls/useCallSession"
import { channelDrawerAtom, pollDrawerAtom } from "@utils/channelAtoms"
import { isThreadOpen } from "@utils/routes"

/** How this channel's view shows the current call, whichever channel the call is in. */
export const useCallView = (channelID: string): CallView => {
    const channelDrawer = useAtomValue(channelDrawerAtom(channelID))
    const pollDrawer = useAtomValue(pollDrawerAtom(channelID))
    return callViewFor({
        inCall: useIsInCall(),
        prefersPanel: useAtomValue(callPanelOpenAtom),
        isMobile: useIsMobile(),
        threadOpen: isThreadOpen(useLocation().pathname),
        drawerOpen: channelDrawer !== "" || pollDrawer !== null,
    })
}
