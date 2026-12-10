import { describe, expect, it } from "vitest"
import { isQuiz, quizOrder, quizRows } from "./quiz"
import type { RecapData, RecapPerson } from "../types"

const person = (user: string, last_activity: string, count = 1): RecapPerson => ({
    user, full_name: user, first_name: user, channel: "dm", image: null, last_activity, count,
})

const recapWith = (people: RecapPerson[]): RecapData => ({ available: true, year: 2026, qualifies: true, total_messages: 1200, threads: [], people })

describe("isQuiz", () => {
    it("asks only when there are two or more people", () => {
        expect(isQuiz(recapWith([]))).toBe(false)
        expect(isQuiz(recapWith([person("a", "2026-12-01 10:00:00.000000")]))).toBe(false)
        expect(isQuiz(recapWith([person("a", "2026-12-01 10:00:00.000000"), person("b", "2026-12-02 10:00:00.000000")]))).toBe(true)
        expect(isQuiz({ ...recapWith([]), people: undefined })).toBe(false)
    })
})

describe("quizOrder", () => {
    it("sorts by most recent activity, not count, with ties by user", () => {
        const people = [
            person("a@example.com", "2026-12-01 10:00:00.000000", 99),
            person("c@example.com", "2026-12-05 10:00:00.000000", 1),
            person("b@example.com", "2026-12-05 10:00:00.000000", 1),
        ]
        expect(quizOrder(people).map(({ user }) => user)).toEqual(["b@example.com", "c@example.com", "a@example.com"])
    })
})

describe("quizRows", () => {
    it("moves two people in reverse quiz order by one row each", () => {
        const people = [person("top", "2026-12-01 10:00:00.000000", 9), person("second", "2026-12-02 10:00:00.000000", 4)]
        expect(quizRows(people).map(({ person, rank, shift }) => [person.user, rank, shift])).toEqual([
            ["second", 1, 1],
            ["top", 0, -1],
        ])
    })
    it("leaves people already in rank order in place", () => {
        const people = [person("top", "2026-12-02 10:00:00.000000", 9), person("second", "2026-12-01 10:00:00.000000", 4)]
        expect(quizRows(people).map(({ shift }) => shift)).toEqual([0, 0])
    })
    it("ranks by payload order, not by count", () => {
        const people = [
            person("first", "2026-12-01 10:00:00.000000", 1),
            person("second", "2026-12-03 10:00:00.000000", 5),
            person("third", "2026-12-02 10:00:00.000000", 3),
        ]
        const ranks = Object.fromEntries(quizRows(people).map(({ person, rank }) => [person.user, rank]))
        expect(ranks).toEqual({ first: 0, second: 1, third: 2 })
    })
})
