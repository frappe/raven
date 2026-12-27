import { useCallback } from "react"
import { useSetAtom } from "jotai"
import { useIsMobile } from "@hooks/use-mobile"
import { channelDrawerAtom, makeMessageTarget, messageTargetAtom } from "@utils/channelAtoms"

/**
 * Jumps a channel's stream to a message from inside its drawer. Uses the same
 * target atom as replies, deep links and notifications.
 */
export const useJumpToMessage = (channelID: string) => {
    const isMobile = useIsMobile()
    const setMessageTarget = useSetAtom(messageTargetAtom(channelID))
    const setDrawerType = useSetAtom(channelDrawerAtom(channelID))

    return useCallback((messageID: string) => {
        setMessageTarget(makeMessageTarget(messageID))
        // On mobile the drawer is a bottom sheet that covers the stream. Close it
        // so the jump can be seen. The desktop side rail can stay open.
        if (isMobile) setDrawerType("")
    }, [isMobile, setMessageTarget, setDrawerType])
}
