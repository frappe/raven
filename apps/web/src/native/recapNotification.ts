import { siteFetch, siteOrigin } from "@lib/site"
import _ from "@lib/translate"
import { ravenShell } from "./shell"

type RecapForecast = { year: number; qualifies: boolean; viewed: boolean; opens_at: string }

const DECEMBER = 11
// The December day the recap opens on (OPENING_DAY in raven/year_recap/window.py).
const OPENING_DAY = 20
const NOTIFICATION_HOUR = 10

/** The later of 10:00 on the opening day and the opening time, both in device time; null when it is not after `now`. */
export function notificationTime(opensAt: string, now: Date): Date | null {
    const opens = new Date(opensAt)
    const morning = new Date(opens.getFullYear(), DECEMBER, OPENING_DAY, NOTIFICATION_HOUR)
    const time = opens > morning ? opens : morning
    return time > now ? time : null
}

const notificationTag = () => `recap:${new URL(siteOrigin()).hostname}`

async function fetchForecast(): Promise<RecapForecast> {
    const response = await siteFetch("/api/method/raven.api.year_recap.will_have_recap")
    if (!response.ok) throw new Error(`Recap forecast failed (${response.status})`)
    return (await response.json()).message
}

/**
 * Asks the native shell to post "your recap is ready" at the recap's opening. Only a launch in December asks the site.
 * Posting again under the same tag replaces the earlier one; a failure is left for the next launch.
 */
export async function scheduleRecapNotification(): Promise<void> {
    if (new Date().getMonth() !== DECEMBER) return
    try {
        const { year, qualifies, viewed, opens_at } = await fetchForecast()
        const { plugin } = await ravenShell()
        // Viewed on another device: the one this device scheduled earlier is withdrawn.
        if (viewed) return await plugin.cancelNotification({ tag: notificationTag() })
        const time = qualifies ? notificationTime(opens_at, new Date()) : null
        if (!time) return
        await plugin.showNotification({
            title: _("Your {0} in Raven", [String(year)]),
            body: _("Your recap is ready."),
            at: time.getTime(),
            tag: notificationTag(),
            data: { message_url: `${siteOrigin()}/raven/recap` },
        })
    } catch {
        // Offline, signed out or no plugin: nothing is shown, and the next launch tries again.
    }
}

/** Withdraws the scheduled notification: the recap has been viewed on this device. */
export async function cancelRecapNotification(): Promise<void> {
    try {
        const { plugin } = await ravenShell()
        await plugin.cancelNotification({ tag: notificationTag() })
    } catch {
        // No plugin, or nothing was scheduled.
    }
}
