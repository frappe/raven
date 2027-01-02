import { Headphones } from "lucide-react"
import _ from "@lib/translate"
import { useLiveCallCount } from "@stores/calls/useLiveCallCount"

/** How many people are in the channel's call, on its sidebar row. Nothing when there is no call. */
export const LiveCallCount = ({ channelID }: { channelID: string }) => {
    const people = useLiveCallCount(channelID)
    return people > 0 ? <LiveCallCountView people={people} /> : null
}

export const LiveCallCountView = ({ people }: { people: number }) => (
    <span
        role="img"
        aria-label={_("{0} in the call", [String(people)])}
        className="flex shrink-0 items-center gap-1 text-base font-normal tabular-nums text-ink-green-8 md:text-sm"
    >
        <Headphones className="size-3.5" aria-hidden="true" />
        {people}
    </span>
)
