import type { CSSProperties } from "react"
import _, { withElements } from "@lib/translate"
import { formatNumber } from "../format"
import type { RecapPolls, SheetProps } from "../types"
import { Numeral } from "./Odometer"

/** How many polls the viewer voted in, and how often the poll went their way. */
export function PollsSheet({ recap }: SheetProps) {
    const polls = recap.polls
    if (!polls) return null
    const decided = polls.with_majority + polls.against_majority
    const undecided = polls.voted - decided
    return (
        <>
            <div className="copy">
                <p className="lead" data-in="blur">{_("You also voted in")}</p>
                <Numeral value={polls.voted} />
                <p className="title sm" data-in="blur" style={{ "--d": "560ms" } as CSSProperties}>
                    {polls.voted === 1 ? _("poll.") : _("polls.")}
                </p>
                {decided > 0 && (
                    <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                        <PollsNote polls={polls} />
                    </p>
                )}
            </div>
            <div className="figure">
                <div className="card poll" data-in="rise" style={{ "--d": "420ms" } as CSSProperties}>
                    <p className="p-q">{_("How did you vote?")}</p>
                    <div role="list" className="p-options">
                        <PollOption label={_("With the majority")} count={polls.with_majority} voted={polls.voted} position={0} />
                        <PollOption label={_("Against it")} count={polls.against_majority} voted={polls.voted} position={1} />
                        {undecided > 0 && <PollOption label={_("No majority")} count={undecided} voted={polls.voted} position={2} />}
                    </div>
                    <p className="p-foot">{polls.voted === 1 ? _("1 vote") : _("{0} votes", [formatNumber(polls.voted)])}</p>
                </div>
            </div>
        </>
    )
}

type PollOptionProps = { label: string; count: number; voted: number; position: number }

/** One outcome drawn as a Raven poll option: label, count, and a bar for its share of the votes. */
function PollOption({ label, count, voted, position }: PollOptionProps) {
    return (
        <div role="listitem" className={position === 0 ? "p-opt top" : "p-opt"} style={{ "--k": position, "--share": count / voted } as CSSProperties}>
            <i aria-hidden="true" />
            <span>{label}</span>
            <b>{formatNumber(count)}</b>
        </div>
    )
}

/** Decided polls an aside needs before the rate says anything about the viewer. */
const DECIDED_FOR_ASIDE = 5

/** How the decided polls went for the viewer, plus an aside when enough of them lean far either way. */
function PollsNote({ polls }: { polls: RecapPolls }) {
    if (polls.voted === 1) return <>{polls.with_majority ? _("It went the way you voted.") : _("It went the other way.")}</>
    const bold = <strong>{formatNumber(polls.with_majority)}</strong>
    const decided = polls.with_majority + polls.against_majority
    const rate = polls.with_majority / decided
    const telling = decided >= DECIDED_FOR_ASIDE
    return (
        <>
            {withElements(_("{0} of them went the way you voted."), [bold])}
            {telling && rate >= 0.75 && ` ${_("You read the room.")}`}
            {telling && rate <= 0.4 && ` ${_("You vote your own way.")}`}
        </>
    )
}
