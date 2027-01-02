import { UserAvatar } from "@components/features/message/UserAvatar"
import _ from "@lib/translate"
import { cn } from "@lib/utils"
import { visibleFaces, type CallPerson } from "@stores/calls/callPeople"
import { personLabel } from "../personLabel"

const MAX_FACES = 3

/** Overlapping faces of the people in the call. A green ring marks who is speaking. */
export const CallFaces = ({ people, className }: { people: CallPerson[]; className?: string }) => (
    <ul aria-label={_("People in the call")} className={cn("flex shrink-0 items-center -space-x-1", className)}>
        {visibleFaces(people, MAX_FACES).map((person) => <Face key={person.id} person={person} />)}
        {people.length > MAX_FACES && (
            <li className="ps-2 text-sm text-ink-gray-6">{_("+{0}", [String(people.length - MAX_FACES)])}</li>
        )}
    </ul>
)

const Face = ({ person }: { person: CallPerson }) => (
    <li
        aria-label={personLabel(person)}
        data-speaking={person.speaking}
        className={cn(
            "relative flex rounded-full ring-2 ring-surface-base transition-shadow",
            person.speaking && "z-10 ring-outline-green-6",
        )}
    >
        <UserAvatar user={person.user} size="xs" showStatusIndicator={false} showBotIndicator={false} className="flex" />
    </li>
)
