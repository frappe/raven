import type { CSSProperties } from "react"
import _ from "@lib/translate"
import { formatNumber } from "../format"
import { messageUrl, Opens } from "../links"
import type { RecapTopPoll, SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { Statement } from "./Statement"

/** The year's most voted polls, each with its top answer. */
export function TopPollsSheet({ recap, frame }: SheetProps) {
    const polls = recap.top_polls ?? []
    const top = polls[0]
    if (!top) return null
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("The biggest polls this year")}</p>
                <Statement
                    sentence={top.votes === 1 ? _("{0} vote on a single poll.") : _("{0} votes on a single poll.")}
                    figure={<Numeral value={top.votes} />}
                    tailDelay="560ms"
                />
            </div>
            <div className="figure">
                <div className="card list" role="list" data-in="rise" style={{ "--d": "420ms", "--rows": "700ms", "--bars": "1050ms" } as CSSProperties}>
                    {polls.map((poll, position) => (
                        <Opens key={poll.poll} href={poll.message && messageUrl(poll.message)} frame={frame} role="listitem" className={position === 0 ? "row top" : "row"} style={{ "--k": position, "--share": poll.votes / top.votes } as CSSProperties}>
                            <i className="fill" />
                            <span className="who">
                                <span className="name"><span className="pan">{poll.question}</span></span>
                                <span className="sub">{pollDetail(poll)}</span>
                            </span>
                            <span className="count">{formatNumber(poll.votes)}</span>
                        </Opens>
                    ))}
                </div>
            </div>
        </>
    )
}

/** The poll's top answer, or its channel when no answer leads. */
function pollDetail(poll: RecapTopPoll): string {
    return poll.leading ? _("Top answer: {0}", [poll.leading.option]) : `#${poll.channel_name}`
}
