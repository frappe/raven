import type { ChannelListItem } from "@raven/types/common/ChannelListItem"

/** The channel part of a path, without an open thread: `/:workspace/:channel/thread/:id` drops its last two segments. */
export const channelPathOf = (pathname: string) => {
    const parts = pathname.split("/")
    // A thread follows a channel, so "/thread/general" is a workspace named thread, not an open thread.
    return parts.length >= 5 && parts[parts.length - 2] === "thread" ? parts.slice(0, -2).join("/") : pathname
}

export const isThreadOpen = (pathname: string) => channelPathOf(pathname) !== pathname

type ThreadParent = Pick<ChannelListItem, "name" | "workspace" | "is_direct_message">

/**
 * Where a thread opens: under its parent channel's own route, so it works from panes
 * (search, notifications, later) whose path carries no channel. Without the channel's
 * record, the current channel path stands in for it.
 */
export const threadLinkFor = (threadID: string, parent: ThreadParent | undefined, pathname: string) => {
    const current = channelPathOf(pathname)
    const base = parent
        ? parent.is_direct_message === 1
            ? `/dm-channel/${encodeURIComponent(parent.name)}`
            : `/${encodeURIComponent(parent.workspace ?? "")}/${encodeURIComponent(parent.name)}`
        : current
    const id = encodeURIComponent(threadID)
    // From elsewhere the channel opens fresh, so also select the thread's root message (same id).
    const to = current === base ? `${base}/thread/${id}` : `${base}/thread/${id}?message_id=${id}`
    // Replace when a thread is already open, so back never cycles through threads.
    return { to, replace: current !== pathname }
}

/** The same path under another workspace: swaps the first segment and keeps the rest, such as an open thread. */
export const pathInWorkspace = (pathname: string, workspaceID: string) =>
    pathname.replace(/^\/[^/]*/, `/${encodeURIComponent(workspaceID)}`)
