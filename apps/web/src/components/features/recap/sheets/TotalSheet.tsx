import type { CSSProperties } from "react"
import _, { withElements } from "@lib/translate"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import { formatNumber } from "../format"
import { FEW_MESSAGES } from "../sheets"
import type { RecapSender, SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { avatarUser, RecapAvatar } from "./PeopleSheet"
import { Statement } from "./Statement"

const DAYS_IN_YEAR = 365
const WEEKS_IN_YEAR = 52

/** The site's message count, the viewer's share of it, and the people who sent the most. */
export function TotalSheet({ recap }: SheetProps) {
    const yours = recap.your_messages ?? 0
    const senders = recap.top_senders ?? []
    return (
        <>
            <div className="copy">
                <Statement sentence={_("This year, your team sent {0} messages on Raven.")} figure={<Numeral value={recap.total_messages} />} tailDelay="620ms" />
                {yours > 0 && (
                    <p className="note" data-in="blur" style={{ "--d": "1450ms" } as CSSProperties}>
                        <ShareLine yours={yours} />
                    </p>
                )}
            </div>
            {senders.length > 0 && (
                <div className="figure">
                    <SenderList senders={senders} />
                </div>
            )}
        </>
    )
}

/** The viewer's count, with how many that is a day, or a week for a smaller count. */
function ShareLine({ yours }: { yours: number }) {
    const count = <strong>{formatNumber(yours)}</strong>
    const perDay = Math.round(yours / DAYS_IN_YEAR)
    if (perDay >= 2) return withElements(_("{0} of them were yours. That's about {1} a day."), [count, formatNumber(perDay)])
    if (yours >= FEW_MESSAGES) return withElements(_("{0} of them were yours. That's about {1} a week."), [count, formatNumber(Math.round(yours / WEEKS_IN_YEAR))])
    if (yours === 1) return withElements(_("{0} of them was yours. Short and to the point."), [count])
    return withElements(_("{0} of them were yours. Short and to the point."), [count])
}

/** The top senders, each with a bar for their count against the first. The viewer's own row says "You". */
function SenderList({ senders }: { senders: RecapSender[] }) {
    const { myProfile } = useCurrentRavenUser()
    const most = senders[0].count
    return (
        <div className="card list" role="list" data-in="rise" style={{ "--d": "760ms", "--rows": "1000ms", "--bars": "1350ms" } as CSSProperties}>
            {senders.map((sender, position) => (
                <div key={sender.user} role="listitem" className={position === 0 ? "row top" : "row"} style={{ "--k": position, "--share": sender.count / most } as CSSProperties}>
                    <i className="fill" />
                    <RecapAvatar user={avatarUser(sender)} />
                    <span className="who">
                        <span className="name"><span className="pan">{sender.user === myProfile?.name ? _("You") : sender.full_name}</span></span>
                    </span>
                    <span className="count">{formatNumber(sender.count)}</span>
                </div>
            ))}
        </div>
    )
}
