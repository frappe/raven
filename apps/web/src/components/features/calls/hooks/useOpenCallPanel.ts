import { useSetAtom } from "jotai"
import { useLocation, useNavigate } from "react-router-dom"
import { callPanelOpenAtom } from "@stores/calls/callPanelPreference"
import { channelDrawerAtom, pollDrawerAtom } from "@utils/channelAtoms"
import { channelPathOf, isThreadOpen } from "@utils/routes"

/** Opens the call panel beside this channel, closing whatever uses its place. */
export const useOpenCallPanel = (channelID: string) => {
    const setPanelOpen = useSetAtom(callPanelOpenAtom)
    const setChannelDrawer = useSetAtom(channelDrawerAtom(channelID))
    const setPollDrawer = useSetAtom(pollDrawerAtom(channelID))
    const { pathname } = useLocation()
    const navigate = useNavigate()

    return () => {
        setPanelOpen(true)
        setChannelDrawer("")
        setPollDrawer(null)
        if (isThreadOpen(pathname)) navigate(channelPathOf(pathname), { replace: true })
    }
}
