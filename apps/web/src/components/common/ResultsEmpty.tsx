import { SearchX, type LucideIcon } from "lucide-react"
import _ from "@lib/translate"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@components/ui/empty"

/** A search or filter that matched nothing, on the search page and in the channel drawer. */
export const NoResults = ({ title, overlay }: {
    title: string
    /** Centre over the nearest positioned ancestor (the search page's pane), not the results area. */
    overlay?: boolean
}) => {
    const empty = (
        <Empty>
            <EmptyMedia><SearchX /></EmptyMedia>
            <EmptyHeader>
                <EmptyTitle>{title}</EmptyTitle>
                <EmptyDescription>{_("Try a different search or adjust your filters.")}</EmptyDescription>
            </EmptyHeader>
        </Empty>
    )
    // pointer-events-none keeps the filters under the overlay clickable.
    return overlay ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center">{empty}</div> : empty
}

/** A drawer tab with nothing in it yet, shown with the tab's own icon. */
export const NothingYet = ({ title, icon: Icon }: { title: string; icon: LucideIcon }) => (
    <Empty>
        <EmptyMedia><Icon /></EmptyMedia>
        <EmptyHeader>
            <EmptyTitle>{title}</EmptyTitle>
        </EmptyHeader>
    </Empty>
)
