import type { CSSProperties } from "react"
import _ from "@lib/translate"
import { textDirection } from "@lib/locale"
import { TeaserText } from "@components/common/TeaserText"
import { GroupedAvatars } from "@components/ui/grouped-avatars"
import { formatNumber } from "../format"
import type { RecapParticipant, RecapThread, SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { Statement } from "./Statement"

/** Replies the top thread needs before the note says it kept going. */
const LONG_THREAD = 10

/** The site's longest threads, dealt on as cards. */
export function ThreadsSheet({ recap }: SheetProps) {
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
            <div className="figure">
                <div className="threads">
                    {recap.threads.map((thread, position) => (
                        <ThreadCard key={thread.thread} thread={thread} position={position} share={thread.replies / top.replies} />
                    ))}
                </div>
            </div>
        </>
    )
}

function ThreadCard({ thread, position, share }: { thread: RecapThread; position: number; share: number }) {
    return (
        <article className="card thread" style={{ "--k": position } as CSSProperties}>
            <div className="t-title"><TeaserText text={thread.title} /></div>
            <div className="t-meta">
                <span className="t-people" aria-hidden="true">
                    <GroupedAvatars users={thread.participants.map(avatarUser)} size="sm" />
                </span>
                <b>{thread.replies === 1 ? _("1 reply") : _("{0} replies", [formatNumber(thread.replies)])}</b>
                <span className="t-channel" dir={textDirection(thread.channel_name)}><span className="pan">#{thread.channel_name}</span></span>
            </div>
            <div className="t-bar"><i style={{ "--share": share } as CSSProperties} /></div>
        </article>
    )
}

/** The shape `GroupedAvatars` takes, for a thread participant. */
function avatarUser({ user, full_name, image }: RecapParticipant) {
    return { name: user, full_name, user_image: image ?? undefined }
}
