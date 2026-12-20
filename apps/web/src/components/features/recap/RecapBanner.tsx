import { useState } from "react"
import { Link } from "react-router-dom"
import { ChevronRight, Bird } from "lucide-react"
import { SidebarCard, SidebarCardAction } from "@components/channel-sidebar/SidebarCard"
import { LeavingRow } from "@components/common/LeavingRow"
import { ProfileRow } from "@components/features/profile/ProfileRow"
import { LEAVE_EXIT_MS } from "@hooks/useStickyThenLeave"
import { useSwipeAway } from "@hooks/useSwipeAway"
import { useRecapEntry } from "@hooks/useYearRecap"
import _ from "@lib/translate"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"

const RECEIVED = () => _("You've received a special Raven")

/** The viewer's first name for the greeting, once their profile has loaded. */
function useFirstName(): string | undefined {
    const { myProfile } = useCurrentRavenUser()
    return myProfile?.first_name || myProfile?.full_name
}

/** Desktop: the sidebar card that opens the year recap, until the recap is watched to the end or the card dismissed. */
export const RecapBanner = () => {
    const { year, banner, dismiss } = useRecapEntry()
    const name = useFirstName()
    if (!banner || !year) return null
    const title = name ? _("Hey {0}, you've received a special Raven", [name]) : RECEIVED()

    return (
        <SidebarCard theme="gray" icon={Bird} title={title} onDismiss={dismiss}>
            <SidebarCardAction theme="gray" asChild>
                <Link to="/recap">{_("Open")}</Link>
            </SidebarCardAction>
        </SidebarCard>
    )
}

/** The phone's row that opens the recap, one of the profile page's rows. */
const RecapLink = ({ label, description }: { label: string; description?: string }) => (
    <Link to="/recap" className="block rounded-lg outline-none ring-outline-gray-2 focus-visible:ring-2">
        {/* `chevron` gives the press feedback; the trailing one is drawn like the page's other chevrons. */}
        <ProfileRow icon={Bird} label={label} description={description} chevron trailing={<ChevronRight className="size-4" />} className="rounded-lg" />
    </Link>
)

/** Phone: the row under the home header that opens the year recap, until the recap is viewed or the row swiped away. */
export const RecapRow = () => {
    const { year, banner, dismiss } = useRecapEntry()
    const name = useFirstName()
    const [leaving, setLeaving] = useState(false)
    // The row leaves first; dismissing at once would drop it mid-flight.
    const swipe = useSwipeAway(() => {
        setLeaving(true)
        window.setTimeout(dismiss, LEAVE_EXIT_MS)
    })
    if (!banner || !year) return null

    return (
        <LeavingRow leaving={leaving}>
            <div className="pt-2 [touch-action:pan-y]" {...swipe.handlers}>
                <div ref={swipe.rowRef}>
                    {/* One line would be cut on a phone, so the greeting and the news take a line each. */}
                    {name ? <RecapLink label={_("Hey {0}", [name])} description={RECEIVED()} /> : <RecapLink label={RECEIVED()} />}
                </div>
            </div>
        </LeavingRow>
    )
}

/** Phone: the profile page's row for a recap that has been viewed or whose home row was swiped away. */
export const RecapProfileRow = () => {
    const { year, link } = useRecapEntry()
    if (!link || !year) return null

    return (
        <div className="px-1">
            <RecapLink label={_("Your {0} recap", [String(year)])} />
        </div>
    )
}
