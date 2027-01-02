import _ from "@lib/translate"
import { cn } from "@lib/utils"
import type { CallState } from "@stores/calls/callState"
import { formatElapsed } from "@utils/callLabels"
import { useElapsedSeconds } from "./hooks/useElapsedSeconds"

interface CallStatusLineProps {
    state: CallState
    /** When the call started, in milliseconds. */
    startedAt: number
    className?: string
}

const noticeFor = ({ phase, reconnecting }: CallState) => {
    if (phase === "joining") return _("Joining…")
    return reconnecting ? _("Reconnecting…") : ""
}

/** "Joining…", "Reconnecting…" or the running time. */
export const CallStatusLine = ({ state, startedAt, className }: CallStatusLineProps) => {
    const notice = noticeFor(state)
    return (
        <span className={cn("shrink-0 text-sm text-ink-gray-6 tabular-nums", className)}>
            <span role="status">{notice}</span>
            {!notice && <CallTimer startedAt={startedAt} />}
        </span>
    )
}

const CallTimer = ({ startedAt }: { startedAt: number }) => (
    <time aria-label={_("Time in the call")}>{formatElapsed(useElapsedSeconds(startedAt))}</time>
)
