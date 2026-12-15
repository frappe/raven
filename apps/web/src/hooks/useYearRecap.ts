import { useEffect, useRef, useState } from "react"
import { atom, useAtom, useSetAtom } from "jotai"
import { useFrappePostCall } from "frappe-react-sdk"
import { useLocalStorage } from "usehooks-ts"
import { siteKey } from "@lib/site"
import type { YearRecap } from "@components/features/recap/types"

const QUICK_POLLS = 3
const QUICK_POLL_MS = 1000
const POLL_INTERVAL_MS = 3000
const MAX_POLL_ATTEMPTS = 20
const RECHECK_MS = 3 * 60 * 60 * 1000
const SEASON_CHECK_MS = 60 * 60 * 1000

const yearRecapAtom = atom<YearRecap | undefined>(undefined)
// The request in flight, shared by every mounted useYearRecap.
let inFlight: Promise<YearRecap> | undefined

/** Dec 19 to Jan 6 inclusive, in device time: a day either side of the recap window. */
export function inRecapSeason(now: Date): boolean {
    const month = now.getMonth()
    const day = now.getDate()
    return (month === 11 && day >= 19) || (month === 0 && day <= 6)
}

/** Ask again while the recap is being built, or has not opened yet (a tab left open into the opening day). */
export function shouldPoll(recap: YearRecap | undefined, attempts: number): boolean {
    return !!recap && (!recap.available || "pending" in recap) && attempts < MAX_POLL_ATTEMPTS
}

/** The wait before the next fetch: hours for a recap that has not opened, short at first for a build that finishes quickly. */
export function pollDelay(recap: YearRecap, attempts: number): number {
    if (!recap.available) return RECHECK_MS
    return attempts <= QUICK_POLLS ? QUICK_POLL_MS : POLL_INTERVAL_MS
}

/** Fetches the recap, asking again while the server is building it or has not opened it. */
export function useYearRecap(enabled = true): { recap?: YearRecap; error?: unknown } {
    const [shared, setShared] = useAtom(yearRecapAtom)
    // "Not open" is each mount's own answer: the recap may have opened by the next mount.
    const [closed, setClosed] = useState<YearRecap>()
    const recap = shared ?? closed
    const [error, setError] = useState<unknown>()
    const attempts = useRef(0)
    const { call } = useFrappePostCall<{ message: YearRecap }>("raven.api.year_recap.get_year_recap")

    useEffect(() => {
        if (!enabled) return
        const fetchRecap = () => {
            inFlight ??= call({})
                .then((response) => response.message)
                .finally(() => { inFlight = undefined })
            inFlight.then((message) => {
                attempts.current += 1
                if (message.available) setShared(message)
                else setClosed(message)
            }, setError)
        }

        if (!recap) {
            fetchRecap()
            return
        }
        if (!shouldPoll(recap, attempts.current)) {
            // Still being built after the last attempt: the page leaves instead of counting for good.
            if ("pending" in recap) setError(new Error("The recap is still being built"))
            return
        }
        const timer = setTimeout(fetchRecap, pollDelay(recap, attempts.current))
        return () => clearTimeout(timer)
    }, [enabled, recap])

    return { recap, error }
}

type RecapEntry = { year?: number; banner: boolean; link: boolean }

/** How the recap is offered: a banner until it is viewed or dismissed (`dismissedYear`), then a quieter link. */
export function recapEntry(recap: YearRecap | undefined, dismissedYear?: number | null): RecapEntry {
    if (!recap || !recap.available || "pending" in recap) return { banner: false, link: false }
    const banner = recap.qualifies && !recap.viewed && dismissedYear !== recap.year
    return { year: recap.year, banner, link: !banner }
}

/** Whether the device clock is in the recap season; checked every hour, for a tab opened before it. */
function useInRecapSeason(): boolean {
    const [inSeason, setInSeason] = useState(() => inRecapSeason(new Date()))
    useEffect(() => {
        const timer = setInterval(() => setInSeason(inRecapSeason(new Date())), SEASON_CHECK_MS)
        return () => clearInterval(timer)
    }, [])
    return inSeason
}

const HINT_MS = 6000
// Set by a dismissal: the hint that says where the recap stays.
const recapHintAtom = atom(false)

/** The recap's entry points, asking the server only in the recap season. `dismiss` hides this year's banner on this device. */
export function useRecapEntry(): RecapEntry & { dismiss: () => void } {
    const [dismissedYear, setDismissedYear] = useLocalStorage<number | null>(siteKey("raven-recap-banner-dismissed"), null)
    const showHint = useSetAtom(recapHintAtom)
    const entry = recapEntry(useYearRecap(useInRecapSeason()).recap, dismissedYear)
    const dismiss = () => {
        setDismissedYear(entry.year ?? null)
        showHint(true)
    }
    return { ...entry, dismiss }
}

/** Whether to point at where the recap stays, for a few seconds after its banner is dismissed. `hide` ends it early. */
export function useRecapHint(): { shown: boolean; hide: () => void } {
    const [shown, setShown] = useAtom(recapHintAtom)
    useEffect(() => {
        if (!shown) return
        const timer = setTimeout(() => setShown(false), HINT_MS)
        return () => clearTimeout(timer)
    }, [shown])
    return { shown, hide: () => setShown(false) }
}

/** Marks the recap viewed; a failed call is ignored, and the next open tries again. */
export function useMarkRecapViewed(): () => void {
    const setRecap = useSetAtom(yearRecapAtom)
    const { call } = useFrappePostCall("raven.api.year_recap.mark_year_recap_viewed")

    return () => {
        if (import.meta.env.VITE_NATIVE) void import("../native/recapNotification").then((native) => native.cancelRecapNotification())
        call({})
            .then(() => setRecap((recap) => (recap && recap.available && !("pending" in recap) ? { ...recap, viewed: true } : recap)))
            .catch(() => undefined)
    }
}
