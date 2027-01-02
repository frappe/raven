import type { ReactNode } from "react"
import { Headphones } from "lucide-react"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import _ from "@lib/translate"
import { cn } from "@lib/utils"
import { CallStatusLine } from "../CallStatusLine"
import { EnableSoundButton } from "../controls/EnableSoundButton"
import { LeaveButton } from "../controls/LeaveButton"
import { MuteButton } from "../controls/MuteButton"
import type { CallChannel } from "../hooks/useCallChannel"
import type { CurrentCall } from "../hooks/useCurrentCall"
import { CallFaces } from "./CallFaces"

interface CallChipViewProps {
    call: CurrentCall
    /** Names the call's channel. Off in that channel itself. */
    showChannel: boolean
    /** Touch-sized, and without the leave button: the sheet has it. */
    large: boolean
    /** The button that opens the call. It stretches over the faces, name and time. */
    opener: ReactNode
}

/** From which width of the host each detail shows. Full class names, so Tailwind finds them. */
const WIDTHS = {
    desktop: { channel: "@lg:flex", time: "@md:inline", timeBesideChannel: "@2xl:inline" },
    mobile: { channel: "@min-[22rem]:flex", time: "@min-[22rem]:inline", timeBesideChannel: "@2xl:inline" },
}

/**
 * The collapsed call. Its host is a size container: in a narrow one the time goes
 * first, then the channel's name, so the chip never pushes the title out.
 */
export const CallChipView = ({ call, showChannel, large, opener }: CallChipViewProps) => {
    const { state, people, channel, startedAt } = call
    const size = large ? "md" : "sm"
    const widths = large ? WIDTHS.mobile : WIDTHS.desktop
    const busy = state.phase !== "joined" || state.reconnecting

    return (
        <div
            role="group"
            aria-label={_("Current call")}
            className={cn("flex shrink-0 items-center rounded-md border border-outline-gray-2 bg-surface-base p-px", large ? "h-9" : "h-8")}
        >
            <div className="relative flex h-full items-center gap-2 rounded px-2 transition-colors hover:bg-surface-gray-2">
                {people.length > 0
                    ? <CallFaces people={people} className={cn(busy && "opacity-50")} />
                    : <Headphones className="size-4 shrink-0 text-ink-green-8" aria-hidden="true" />}
                {showChannel && <ChannelName channel={channel} className={widths.channel} />}
                <CallStatusLine state={state} startedAt={startedAt} className={cn("hidden", showChannel ? widths.timeBesideChannel : widths.time)} />
                {opener}
            </div>
            {state.soundBlocked && <EnableSoundButton size={size} />}
            <MuteButton state={state} size={size} variant="ghost" />
            {!large && <LeaveButton size={size} />}
        </div>
    )
}

const ChannelName = ({ channel, className }: { channel: CallChannel; className: string }) => (
    <span className={cn("hidden max-w-28 items-center gap-1 text-sm text-ink-gray-8 @xl:max-w-32", className)}>
        {channel.type && <ChannelIcon type={channel.type} className="size-3.5 shrink-0" />}
        <span className="truncate">{channel.name}</span>
    </span>
)
