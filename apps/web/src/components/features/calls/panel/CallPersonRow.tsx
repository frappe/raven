import { MicOff } from "lucide-react"
import { UserAvatar } from "@components/features/message/UserAvatar"
import _ from "@lib/translate"
import { cn } from "@lib/utils"
import type { CallPerson } from "@stores/calls/callPeople"
import { personLabel } from "../personLabel"
import { SpeakingBars } from "./SpeakingBars"

export const CallPersonRow = ({ person }: { person: CallPerson }) => {
    const { user, isYou, speaking, microphone } = person
    return (
        <li
            aria-label={personLabel(person)}
            data-speaking={speaking}
            className={cn("flex h-11 items-center gap-3 rounded px-2 transition-colors", speaking && "bg-surface-gray-2")}
        >
            <span className={cn("flex rounded-full outline-2 outline-offset-2 outline-transparent transition-[outline-color]", speaking && "outline-outline-green-6")}>
                <UserAvatar user={user} size="md" showStatusIndicator={false} className="flex" />
            </span>
            <span className="min-w-0 flex-1 truncate text-lg text-ink-gray-8 md:text-base">{user.full_name || user.name}</span>
            {isYou && <span className="shrink-0 text-sm text-ink-gray-6">{_("you")}</span>}
            {speaking && <SpeakingBars />}
            {microphone !== "on" && <MutedIcon delayed={microphone === "none"} />}
        </li>
    )
}

/** `delayed`: nothing arrived from this microphone yet, which is normal just after joining. */
const MutedIcon = ({ delayed }: { delayed: boolean }) => (
    <MicOff
        aria-hidden="true"
        className={cn("size-4 shrink-0 text-ink-gray-5", delayed && "animate-in fade-in delay-2000 duration-200 fill-mode-backwards")}
    />
)
