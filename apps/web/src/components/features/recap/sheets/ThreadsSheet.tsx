import type { CSSProperties } from "react"
import _ from "@lib/translate"
import { textDirection } from "@lib/locale"
import { TeaserText } from "@components/common/TeaserText"
import { GroupedAvatars } from "@components/ui/grouped-avatars"
import { formatNumber } from "../format"
import { Opens, threadUrl } from "../links"
import type { Frame, RecapParticipant, RecapThread, SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { Statement } from "./Statement"

/** Replies the top thread needs before the note says it kept going. */
const LONG_THREAD = 10

/** The site's longest threads, dealt on as cards. */
export function ThreadsSheet({ recap, frame }: SheetProps) {
    const top = recap.threads[0]
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("The longest threads this year")}</p>
                <Statement
                    sentence={top.replies === 1 ? _("{0} reply on a single thread.") : _("{0} replies on a single thread.")}
                    figure={<Numeral value={top.replies} />}
                    tailDelay="560ms"
                />
                {top.replies >= LONG_THREAD && (
                    <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                        {_("Some conversations just keep going.")}
                    </p>
                )}
            </div>
            <div className="figure"><ThreadCards threads={recap.threads} frame={frame} /></div>
        </>
    )
}

/** The busiest threads the viewer is a member of. */
export function YourThreadsSheet({ recap, frame }: SheetProps) {
    const threads = recap.your_threads ?? []
    const top = threads[0]
    if (!top) return null
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("The threads you were in the middle of")}</p>
                <Statement
                    sentence={top.replies === 1 ? _("{0} reply in your busiest one.") : _("{0} replies in your busiest one.")}
                    figure={<Numeral value={top.replies} />}
                    tailDelay="560ms"
                />
                {top.replies >= LONG_THREAD && (
                    <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                        {_("Long threads usually mean strong opinions.")}
                    </p>
                )}
            </div>
            <div className="figure"><ThreadCards threads={threads} frame={frame} /></div>
        </>
    )
}

/** Threads as cards, most replies first; each bar is measured against the first. */
function ThreadCards({ threads, frame }: { threads: RecapThread[]; frame: Frame }) {
    return (
        <div className="threads">
            {threads.map((thread, position) => (
                <ThreadCard key={thread.thread} thread={thread} frame={frame} position={position} share={thread.replies / threads[0].replies} />
            ))}
        </div>
    )
}

/** On desktop the card opens its thread in a new tab. */
function ThreadCard({ thread, frame, position, share }: { thread: RecapThread; frame: Frame; position: number; share: number }) {
    return (
        <Opens href={threadUrl(thread.thread)} frame={frame} className="card thread" style={{ "--k": position } as CSSProperties}>
            <div className="t-title"><TeaserText text={thread.title} /></div>
            <div className="t-meta">
                <span className="t-people" aria-hidden="true">
                    <GroupedAvatars users={thread.participants.map(avatarUser)} size="sm" />
                </span>
                <b>{thread.replies === 1 ? _("1 reply") : _("{0} replies", [formatNumber(thread.replies)])}</b>
                <span className="t-channel" dir={textDirection(thread.channel_name)}><span className="pan">#{thread.channel_name}</span></span>
            </div>
            <div className="t-bar"><i style={{ "--share": share } as CSSProperties} /></div>
        </Opens>
    )
}

/** The shape `GroupedAvatars` takes, for a thread participant. */
function avatarUser({ user, full_name, image }: RecapParticipant) {
    return { name: user, full_name, user_image: image ?? undefined }
}
