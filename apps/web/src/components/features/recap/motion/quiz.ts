import { atom } from "jotai"
import type { RecapData, RecapPerson } from "../types"

/** Whether the people sheet is showing its answer. */
export const quizAnsweredAtom = atom(false)

/** A quiz row: `rank` is the person's place in the payload, `shift` the whole rows it moves on the reveal. */
export type QuizRow = { person: RecapPerson; rank: number; shift: number }

/** The people sheet asks first when there are two or more people to pick from. */
export function isQuiz(recap: RecapData): boolean {
    return (recap.people?.length ?? 0) >= 2
}

/** Most recent activity first; ties by user. */
export function quizOrder(people: RecapPerson[]): RecapPerson[] {
    return [...people].sort((a, b) => {
        if (a.last_activity !== b.last_activity) return a.last_activity < b.last_activity ? 1 : -1
        return a.user < b.user ? -1 : 1
    })
}

/** Rows in quiz order; the payload is ordered most messaged first. */
export function quizRows(people: RecapPerson[]): QuizRow[] {
    return quizOrder(people).map((person, position) => {
        const rank = people.indexOf(person)
        return { person, rank, shift: rank - position }
    })
}
