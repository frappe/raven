import { useCursorPages } from "@hooks/useCursorPages"

export type ChannelThreadRow = {
    name: string
    content: string
    author: string
    creation: string
}

/** A channel's thread roots from MariaDB, newest first: the list shown while the threads search is empty. */
export const useChannelThreads = (channelID: string, owner?: string) =>
    useCursorPages<ChannelThreadRow>("raven.api.threads.get_channel_threads", { channel_id: channelID, owner }, "name")
