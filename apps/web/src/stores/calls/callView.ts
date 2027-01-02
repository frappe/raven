/** How a channel view shows the current call: the panel, its collapsed form, or not at all. */
export type CallView = "none" | "panel" | "chip"

interface CallViewInput {
    inCall: boolean
    /** The user's global preference. */
    prefersPanel: boolean
    isMobile: boolean
    /** A thread, channel or poll drawer uses the slot beside the chat. */
    threadOpen: boolean
    drawerOpen: boolean
}

export const callViewFor = ({ inCall, prefersPanel, isMobile, threadOpen, drawerOpen }: CallViewInput): CallView => {
    if (!inCall) return "none"
    // On mobile an open thread covers the channel, and has its own chip.
    if (isMobile) return threadOpen ? "none" : "chip"
    return prefersPanel && !threadOpen && !drawerOpen ? "panel" : "chip"
}
