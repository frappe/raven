import type { MouseEvent } from "react"
import { Link } from "react-router-dom"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import _ from "@lib/translate"
import type { CallChannel } from "../hooks/useCallChannel"

interface CallChannelLinkProps {
    channel: CallChannel
    /** Navigates in place of the link, for a sheet that has to close first. */
    onOpen?: (channel: CallChannel) => void
}

export const CallChannelLink = ({ channel, onOpen }: CallChannelLinkProps) => {
    const onClick = (event: MouseEvent) => {
        if (!onOpen) return
        event.preventDefault()
        onOpen(channel)
    }
    return (
        <Link
            to={channel.href}
            onClick={onClick}
            aria-label={_("Go to {0}", [channel.name])}
            className="flex min-w-0 items-center gap-1 rounded text-lg-medium text-ink-gray-8 hover:underline"
        >
            {channel.type && <ChannelIcon type={channel.type} className="size-4 shrink-0" />}
            <span className="truncate">{channel.name}</span>
        </Link>
    )
}
