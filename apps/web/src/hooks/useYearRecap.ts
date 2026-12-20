import { useEffect, useRef, useState } from "react"
import { atom, useAtom, useSetAtom } from "jotai"
import { useFrappePostCall } from "frappe-react-sdk"
import { useIsMobile } from "@hooks/use-mobile"
import type { RecapDevice, YearRecap } from "@components/features/recap/types"

const MAX_POLL_ATTEMPTS = 20
const RECHECK_MS = 3 * 60 * 60 * 1000
const SEASON_CHECK_MS = 60 * 60 * 1000

const yearRecapAtom = atom<YearRecap | undefined>(undefined)
// The request in flight, shared by every mounted useYearRecap.
let inFlight: Promise<YearRecap> | undefined

/** Dec 20 to Jan 6 inclusive, in device time: a day either side of the recap window. */
export function inRecapSeason(now: Date): boolean {
    const month = now.getMonth()
    const day = now.getDate()
    return (month === 11 && day >= 20) || (month === 0 && day <= 6)
}

/** Ask again every few hours while there is no recap yet: a tab left open into the opening day, or until the nightly job has built it. */
export function shouldPoll(recap: YearRecap | undefined, attempts: number): boolean {
    return !!recap && !recap.available && attempts < MAX_POLL_ATTEMPTS
}

/** Fetches the recap, asking again while the server has none to give. */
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
        if (!shouldPoll(recap, attempts.current)) return
        const timer = setTimeout(fetchRecap, RECHECK_MS)
        return () => clearTimeout(timer)
    }, [enabled, recap])

    return { recap, error }
}

type RecapEntry = { year?: number; banner: boolean; link: boolean }

/** How the recap is offered on `device`: a banner until it is viewed or dismissed there, then a quieter link. */
export function recapEntry(recap: YearRecap | undefined, device: RecapDevice): RecapEntry {
    if (!recap || !recap.available) return { banner: false, link: false }
    const banner = recap.qualifies && !recap.viewed && !recap.dismissed?.[device]
    return { year: recap.year, banner, link: !banner }
}

/** The phone layout counts as mobile, in the app or a browser; everything wider is web. */
function useRecapDevice(): RecapDevice {
    return useIsMobile() ? "mobile" : "web"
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

/** The site's "Show year recap" setting, from boot. Off hides every way in, but the recap page still opens. */
function recapIsShown(): boolean {
    return window.frappe?.boot?.raven_show_year_recap !== 0
}

/** The recap's entry points, asking the server only in the recap season and when the site shows the recap. `dismiss` hides the banner on this kind of device, for good. */
export function useRecapEntry(): RecapEntry & { dismiss: () => void } {
    const device = useRecapDevice()
    const setRecap = useSetAtom(yearRecapAtom)
    const showHint = useSetAtom(recapHintAtom)
    const { call } = useFrappePostCall("raven.api.year_recap.dismiss_year_recap")
    const shown = recapIsShown()
    const { recap } = useYearRecap(useInRecapSeason() && shown)
    // The recap page fills the same store, so the setting is checked here as well.
    const entry = recapEntry(shown ? recap : undefined, device)
    const dismiss = () => {
        // Hidden at once; a failed call brings the banner back on the next load.
        setRecap((recap) => (recap?.available && recap.dismissed ? { ...recap, dismissed: { ...recap.dismissed, [device]: true } } : recap))
        showHint(true)
        call({ device }).catch(() => undefined)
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

type RecapEvent = "opened" | "finished" | "shared" | "downloaded"

/** Reports a step of the recap for usage telemetry. Best effort: a failed call is ignored. */
export function useRecordRecapEvent(): (event: RecapEvent) => void {
    const device = useRecapDevice()
    const { call } = useFrappePostCall("raven.api.year_recap.record_year_recap_event")
    return (event) => { call({ event, device }).catch(() => undefined) }
}

/** Marks the recap viewed; a failed call is ignored, and the next time the last sheet is reached tries again. */
export function useMarkRecapViewed(): () => void {
    const device = useRecapDevice()
    const setRecap = useSetAtom(yearRecapAtom)
    const { call } = useFrappePostCall("raven.api.year_recap.mark_year_recap_viewed")

    return () => {
        if (import.meta.env.VITE_NATIVE) void import("../native/recapNotification").then((native) => native.cancelRecapNotification())
        call({ device })
            .then(() => setRecap((recap) => (recap?.available ? { ...recap, viewed: true } : recap)))
            .catch(() => undefined)
    }
}
