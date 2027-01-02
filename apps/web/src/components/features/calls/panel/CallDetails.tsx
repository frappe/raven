import type { ReactNode } from "react"
import _ from "@lib/translate"
import { cn } from "@lib/utils"
import type { CallPerson } from "@stores/calls/callPeople"
import type { CallState } from "@stores/calls/callState"
import { CallStatusLine } from "../CallStatusLine"
import { EnableSoundButton } from "../controls/EnableSoundButton"
import { LeaveButton } from "../controls/LeaveButton"
import { MicrophoneMenu } from "../controls/MicrophoneMenu"
import { MuteButton } from "../controls/MuteButton"
import type { CallChannel } from "../hooks/useCallChannel"
import type { CurrentCall } from "../hooks/useCurrentCall"
import { CallChannelLink } from "./CallChannelLink"
import { CallPersonRow } from "./CallPersonRow"

interface CallDetailsProps {
    call: CurrentCall
    /** Touch-sized controls. */
    large?: boolean
    /** A button at the end of the header. */
    action?: ReactNode
    onOpenChannel?: (channel: CallChannel) => void
}

/** The call in full: where, how long, who, and the controls. The panel, popover and sheet share it. */
export const CallDetails = ({ call, large = false, action, onOpenChannel }: CallDetailsProps) => (
    <section aria-label={_("Current call")} className="flex min-h-0 w-full flex-1 flex-col">
        <div className={cn("flex h-11 shrink-0 items-center justify-between gap-2 ps-3.5 pe-2", !large && "border-b border-outline-gray-2")}>
            <div className="flex min-w-0 items-center gap-2">
                <CallChannelLink channel={call.channel} onOpen={onOpenChannel} />
                <CallStatusLine state={call.state} startedAt={call.startedAt} />
            </div>
            {action}
        </div>
        <CallPeopleList people={call.people} />
        <CallFooter state={call.state} large={large} />
    </section>
)

const CallPeopleList = ({ people }: { people: CallPerson[] }) => (
    <ul aria-label={_("People in the call")} className="flex min-h-11 flex-1 flex-col gap-1 overflow-y-auto p-2">
        {people.map((person) => <CallPersonRow key={person.id} person={person} />)}
    </ul>
)

const CallFooter = ({ state, large }: { state: CallState; large: boolean }) => {
    const size = large ? "lg" : "md"
    return (
        <div className={cn("flex shrink-0 flex-col gap-2 p-2", !large && "border-t border-outline-gray-2")}>
            {state.soundBlocked && <EnableSoundButton size={size} showLabel className="w-full" />}
            <div className="flex items-center gap-2">
                <MuteButton state={state} size={size} variant="subtle" className={large ? "flex-1" : undefined} />
                <MicrophoneMenu state={state} size={size} />
                <LeaveButton size={size} showLabel className={large ? "flex-1" : "ms-auto"} />
            </div>
        </div>
    )
}
