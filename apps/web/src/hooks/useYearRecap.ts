import { useEffect, useRef, useState } from "react"
import { atom, useAtom, useSetAtom } from "jotai"
import { useFrappePostCall } from "frappe-react-sdk"
import type { YearRecap } from "@components/features/recap/types"

const QUICK_POLLS = 3
const QUICK_POLL_MS = 1000
const POLL_INTERVAL_MS = 3000
const MAX_POLL_ATTEMPTS = 20

const yearRecapAtom = atom<YearRecap | undefined>(undefined)

export function shouldPoll(recap: YearRecap | undefined, attempts: number): boolean {
    return !!recap && "pending" in recap && attempts < MAX_POLL_ATTEMPTS
}

/** The wait before the next fetch after `attempts` fetches: short at first, for a build that finishes quickly. */
export function pollDelay(attempts: number): number {
    return attempts <= QUICK_POLLS ? QUICK_POLL_MS : POLL_INTERVAL_MS
}

/** Fetches the recap, polling while the server is still building it. */
export function useYearRecap(): { recap?: YearRecap; error?: unknown } {
    const [recap, setRecap] = useAtom(yearRecapAtom)
    const [error, setError] = useState<unknown>()
    const attempts = useRef(0)
    const { call } = useFrappePostCall<{ message: YearRecap }>("raven.api.year_recap.get_year_recap")

    useEffect(() => {
        const fetchRecap = () =>
            call({})
                .then((response) => {
                    attempts.current += 1
                    setRecap(response.message)
                })
                .catch(setError)

        if (!recap) {
            fetchRecap()
            return
        }
        if (!shouldPoll(recap, attempts.current)) return
        const timer = setTimeout(fetchRecap, pollDelay(attempts.current))
        return () => clearTimeout(timer)
    }, [recap])

    return { recap, error }
}

/** Marks the recap viewed; a failed call is ignored, and the next open tries again. */
export function useMarkRecapViewed(): () => void {
    const setRecap = useSetAtom(yearRecapAtom)
    const { call } = useFrappePostCall("raven.api.year_recap.mark_year_recap_viewed")

    return () => {
        call({})
            .then(() => setRecap((recap) => (recap && recap.available && !("pending" in recap) ? { ...recap, viewed: true } : recap)))
            .catch(() => undefined)
    }
}
