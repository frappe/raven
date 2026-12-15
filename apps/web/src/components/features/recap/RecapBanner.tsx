import { useState } from "react"
import { Link } from "react-router-dom"
import { ChevronRight, Sparkles } from "lucide-react"
import { SidebarCard, SidebarCardAction } from "@components/channel-sidebar/SidebarCard"
import { LeavingRow } from "@components/common/LeavingRow"
import { ProfileRow } from "@components/features/profile/ProfileRow"
import { LEAVE_EXIT_MS } from "@hooks/useStickyThenLeave"
import { useSwipeAway } from "@hooks/useSwipeAway"
import { useRecapEntry } from "@hooks/useYearRecap"
import _ from "@lib/translate"

/** Desktop: the sidebar card that opens the year recap, until the recap is viewed or the card dismissed. */
export const RecapBanner = () => {
    const { year, banner, dismiss } = useRecapEntry()
    if (!banner || !year) return null

    return (
        <SidebarCard theme="gray" icon={Sparkles} title={_("Your {0} recap is ready", [String(year)])} onDismiss={dismiss}>
            <SidebarCardAction theme="gray" asChild>
                <Link to="/recap">{_("Open")}</Link>
            </SidebarCardAction>
        </SidebarCard>
    )
}

/** The phone's row that opens the recap, one of the profile page's rows. */
const RecapLink = ({ label }: { label: string }) => (
    <Link to="/recap" className="block rounded-lg outline-none ring-outline-gray-2 focus-visible:ring-2">
        {/* `chevron` gives the press feedback; the trailing one is drawn like the page's other chevrons. */}
        <ProfileRow icon={Sparkles} label={label} chevron trailing={<ChevronRight className="size-4" />} className="rounded-lg" />
    </Link>
)

/** Phone: the row under the home header that opens the year recap, until the recap is viewed or the row swiped away. */
export const RecapRow = () => {
    const { year, banner, dismiss } = useRecapEntry()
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
                    <RecapLink label={_("Your {0} recap is ready", [String(year)])} />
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
