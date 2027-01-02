import type { Participant } from "@frappe/finch"
import type { UserData } from "@db"
import type { CallState } from "./callState"
import type { LiveCall } from "./types"

/** "none": sends no microphone, because it is still starting or is blocked. */
export type CallMicrophone = "on" | "muted" | "none"

export type CallPerson = {
    id: string
    user: UserData
    isYou: boolean
    speaking: boolean
    microphone: CallMicrophone
}

/** Stands in for someone the server hasn't told us about yet: Finch only knows their name. */
const unknownUser = (name: string) => ({ name, full_name: name, enabled: 1 }) as UserData

/** The people in the current call, once each even if they joined from two tabs. You come first. */
export class CallPeople {
    private readonly userIDs: Map<string, string>

    constructor(
        private readonly state: CallState,
        liveCall: LiveCall | null,
        private readonly usersByID: ReadonlyMap<string, UserData>,
        private readonly currentUserID: string,
    ) {
        this.userIDs = new Map(liveCall?.participants.map(({ connection, user }) => [connection, user]))
    }

    list(): CallPerson[] {
        const people = [...this.participantsByPerson()].map(([id, participants]) => this.toPerson(id, participants))
        return people.sort((a, b) => Number(b.isYou) - Number(a.isYou))
    }

    private userIDOf({ isLocal, id }: Participant): string | undefined {
        return isLocal ? this.currentUserID : this.userIDs.get(id)
    }

    private participantsByPerson(): Map<string, Participant[]> {
        const groups = new Map<string, Participant[]>()
        for (const participant of this.state.participants) {
            const id = this.userIDOf(participant) ?? participant.id
            groups.set(id, [...(groups.get(id) ?? []), participant])
        }
        return groups
    }

    private toPerson(id: string, participants: Participant[]): CallPerson {
        const isYou = id === this.currentUserID
        return {
            id,
            user: this.usersByID.get(id) ?? unknownUser(participants[0].name),
            isYou,
            speaking: participants.some(({ isSpeaking }) => isSpeaking),
            microphone: isYou ? this.ownMicrophone() : microphoneOf(participants),
        }
    }

    /** Not muted while the microphone starts, so your row doesn't flash right after joining. */
    private ownMicrophone(): CallMicrophone {
        return this.state.muted && !this.state.microphoneBusy ? "muted" : "on"
    }
}

/** A muted microphone still has a track, one that never started doesn't. */
const microphoneOf = (participants: Participant[]): CallMicrophone => {
    if (participants.some(({ mic }) => !mic.muted)) return "on"
    return participants.some(({ mic }) => mic.track) ? "muted" : "none"
}

/** The first few people. Someone speaking takes the last place when nobody shown is speaking. */
export const visibleFaces = (people: CallPerson[], max: number): CallPerson[] => {
    const first = people.slice(0, max)
    const speaker = people.find((person) => person.speaking)
    return !speaker || first.some((person) => person.speaking) ? first : [...first.slice(0, max - 1), speaker]
}
