import type { ReactNode } from "react"
import { MessageSquareMore } from "lucide-react"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import { cn } from "@lib/utils"

interface ResultMetaLineProps {
    name?: string
    /** Bolder name, for an unread row. */
    strong?: boolean
    date: string
    workspace?: string
    channel?: Pick<ChannelListItem, "type" | "channel_name">
    /** The other person, for a result in a DM. */
    peerName?: string
}

const Dot = () => <span aria-hidden="true" className="shrink-0 text-ink-gray-4">·</span>

/** Where the result lives: icon and name together, so a narrow row never splits "#" from the channel. */
const Place = ({ icon, name }: { icon: ReactNode; name: string }) => (
    <>
        <Dot />
        <span className="flex min-w-0 shrink-[2] items-baseline gap-0.5 text-ink-gray-4">
            {icon}
            <span className="truncate">{name}</span>
        </span>
    </>
)

/** Who, when and where for a result row: one line, and every name truncates instead of wrapping.
 *  The person keeps their name up to half the line; the workspace shrinks faster than the channel. */
export const ResultMetaLine = ({ name, strong, date, workspace, channel, peerName }: ResultMetaLineProps) => (
    <span className="flex min-w-0 items-baseline gap-1.5 text-content">
        {name && <span className={cn("max-w-1/2 shrink-0 truncate text-ink-gray-8", strong ? "font-semibold" : "font-medium")}>{name}</span>}
        <span className="shrink-0 text-xs text-ink-gray-4">{date}</span>
        {/* A phone has room for the channel, not the workspace too: cut to a letter, it says nothing. */}
        {workspace && (
            <span className="flex min-w-0 shrink-[4] items-baseline gap-1.5 max-sm:hidden">
                <Dot />
                <span className="truncate text-ink-gray-4">{workspace}</span>
            </span>
        )}
        {channel && (
            <Place icon={<ChannelIcon type={channel.type} className="size-3 shrink-0 self-center" />} name={channel.channel_name} />
        )}
        {peerName && <Place icon={<MessageSquareMore className="size-3 shrink-0 self-center" />} name={peerName} />}
    </span>
)
