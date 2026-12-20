import { useState, type CSSProperties } from "react"
import _ from "@lib/translate"
import { formatNumber } from "../format"
import { Opens } from "../links"
import type { RecapSong, SheetProps } from "../types"
import { SiteIcon } from "./LinksSheet"

/** The top links of the music channel, most reactions first. */
export function MusicSheet({ recap, frame }: SheetProps) {
    const music = recap.music
    if (!music) return null
    return (
        <>
            <div className="copy">
                <h2 className="title" data-in="blur">{_("The music your team loved in {0}", [String(recap.year)])}</h2>
            </div>
            <div className="figure">
                <div className="card list" role="list" data-in="rise" style={{ "--d": "420ms", "--rows": "700ms" } as CSSProperties}>
                    {music.links.map((song, position) => (
                        <Opens key={song.url} href={song.url} frame={frame} role="listitem" className={position === 0 ? "row top" : "row"} style={{ "--k": position } as CSSProperties}>
                            <Cover song={song} />
                            <span className="who">
                                <span className="name"><span className="pan">{songName(song)}</span></span>
                                <span className="sub">{song.provider}</span>
                            </span>
                            {song.reactions > 0 && <span className="count">{reactionCount(song.reactions)}</span>}
                        </Opens>
                    ))}
                </div>
            </div>
        </>
    )
}

/** The cover from the link's preview. Without one, or when it fails to load, the site's icon stands in. */
function Cover({ song }: { song: RecapSong }) {
    const [failed, setFailed] = useState(false)
    if (!song.image || failed) return <span className="cover"><SiteIcon provider={song.provider} /></span>
    return <img className="cover" src={song.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

/** The title from the link's preview, or the address without its scheme when there is none. */
export function songName(song: RecapSong): string {
    return song.title || song.url.replace(/^https?:\/\/(www\.)?/, "")
}

function reactionCount(reactions: number): string {
    return reactions === 1 ? _("1 reaction") : _("{0} reactions", [formatNumber(reactions)])
}
