import { useIsMobile } from "@hooks/use-mobile"
import { cn } from "@lib/utils"
import { useCallSpot, useHasCallSpot } from "@stores/calls/callSpots"
import { useIsInCall } from "@stores/calls/useCallSession"
import { DetachedCallChip } from "./HeaderCallChip"

/** Floats over the page: a size container as wide as the page that lets clicks through around the chip. */
const FloatingChip = ({ className }: { className: string }) => (
    <div className={cn("@container pointer-events-none absolute z-20 flex", className)}>
        <div className="pointer-events-auto rounded-md shadow-lg md:shadow-none">
            <DetachedCallChip />
        </div>
    </div>
)

/** The call on a page where nothing else shows it. Sits where a channel header would have it. */
export const PageCallChip = () => {
    const isMobile = useIsMobile()
    const inCall = useIsInCall()
    const shownElsewhere = useHasCallSpot()
    if (!inCall || shownElsewhere) return null
    return isMobile
        ? <FloatingChip className="inset-x-4 bottom-[calc(1rem+var(--inset-bottom))] justify-start" />
        : <div className="relative h-0 shrink-0"><FloatingChip className="inset-x-3 top-2.5 justify-end" /></div>
}

/** The call above the mobile tab bar. `covered`: a page with its own chip lies over the bar. */
export const FooterCallChip = ({ covered }: { covered: boolean }) => {
    const isMobile = useIsMobile()
    const inCall = useIsInCall()
    return inCall && isMobile && !covered ? <FooterChip /> : null
}

const FooterChip = () => {
    useCallSpot()
    return <FloatingChip className="inset-x-4 bottom-full mb-2 justify-start" />
}
