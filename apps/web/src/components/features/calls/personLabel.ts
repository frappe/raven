import _ from "@lib/translate"
import type { CallPerson } from "@stores/calls/callPeople"

/** "Ana", "Ana, speaking" or "Ana, muted", for screen readers. */
export const personLabel = ({ user, speaking, microphone }: CallPerson): string => {
    const name = user.full_name || user.name
    if (speaking) return _("{0}, speaking", [name])
    return microphone === "on" ? name : _("{0}, muted", [name])
}
