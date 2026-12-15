import type { CSSProperties } from "react"
import _, { withElements } from "@lib/translate"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import type { RavenChannel } from "@raven/types/RavenChannelManagement/RavenChannel"
import { formatNumber } from "../format"
import type { RecapChannel, SheetProps } from "../types"
import { Statement } from "./Statement"

/** The channels the viewer was most active in, top one first. */
export function ChannelsSheet({ recap }: SheetProps) {
    const channels = recap.channels ?? []
    const top = channels[0]
    return (
        <>
            <div className="copy">
                <Statement sentence={_("You spent most of your year in {0}")} figure={<ChannelTitle channel={top} />} tailDelay="320ms" />
                <p className="note" data-in="blur" style={{ "--d": "480ms" } as CSSProperties}>
                    <ChannelNote count={top.count} listed={channels.length} />
                </p>
            </div>
            <div className="figure">
                <div className="card list" role="list" data-in="rise" style={{ "--d": "420ms", "--rows": "700ms", "--bars": "1050ms" } as CSSProperties}>
                    {channels.map((channel, position) => (
                        <div key={channel.name} role="listitem" className={position === 0 ? "row top" : "row"} style={{ "--k": position, "--share": channel.count / top.count } as CSSProperties}>
                            <i className="fill" />
                            <ChannelGlyph channel={channel} className="icon" />
                            <span className="name"><span className="pan">{channel.channel_name}</span></span>
                            <span className="count">{formatNumber(channel.count)}</span>
                        </div>
                    ))}
                </div>
            </div>
        </>
    )
}

function ChannelTitle({ channel }: { channel: RecapChannel }) {
    return (
        <h2 className="title xl channel-title" data-in="blur" style={{ "--d": "160ms" } as CSSProperties}>
            <ChannelGlyph channel={channel} className="glyph" />
            {channel.channel_name}
        </h2>
    )
}

/** The top channel's count in bold, then a sentence about the list when it holds more than one channel. */
function ChannelNote({ count, listed }: { count: number; listed: number }) {
    const bold = <strong>{formatNumber(count)}</strong>
    return (
        <>
            {count === 1 ? withElements(_("{0} message or reaction there."), [bold]) : withElements(_("{0} messages and reactions there."), [bold])}
            {listed > 1 && ` ${listed === 5 ? _("The rest of your top five follow.") : _("Here are your top channels.")}`}
        </>
    )
}

/** Only the lock is named for a screen reader; the other icons are decoration. */
export function ChannelGlyph({ channel, className }: { channel: RecapChannel; className: string }) {
    const type = iconType(channel)
    if (type === "Private") return <ChannelIcon type={type} className={className} role="img" aria-label={_("Private channel")} />
    return <ChannelIcon type={type} className={className} aria-hidden="true" />
}

/** A channel in a private workspace is private too, so it gets the lock. */
function iconType(channel: RecapChannel): RavenChannel["type"] {
    return channel.private ? "Private" : (channel.type as RavenChannel["type"])
}
