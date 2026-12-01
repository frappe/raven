/**
 * Routes that don't show the sidebar
 */
export const SIDEBAR_LESS_ROUTES = new Set<string>([
    "/threads",
    "/notifications",
    "/search",
    "/dm-channel",
    "/later",
    "/scheduled-messages",
])

/** The channel part of a path, without an open thread: `/:workspace/:channel/thread/:id` drops its last two segments. */
export const channelPathOf = (pathname: string) => {
    const parts = pathname.split("/")
    // A thread follows a channel, so "/thread/general" is a workspace named thread, not an open thread.
    return parts.length >= 5 && parts[parts.length - 2] === "thread" ? parts.slice(0, -2).join("/") : pathname
}

export const isThreadOpen = (pathname: string) => channelPathOf(pathname) !== pathname
