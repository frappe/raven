import { House } from "lucide-react"
import { Badge } from "@components/ui/badge"
import { useIsUserWorkingFromHome } from "@hooks/useIsUserWorkingFromHome"
import _ from "@lib/translate"
import { cn } from "@lib/utils"

/** "Working from home" pill, placed next to OnLeaveBadge. Renders nothing unless the user is working from home today. */
export const WorkFromHomeBadge = ({ userID, size = "md", className }: { userID: string; size?: "sm" | "md" | "lg"; className?: string }) => {
    const isWorkingFromHome = useIsUserWorkingFromHome(userID)
    if (!isWorkingFromHome) return null

    return (
        <Badge variant="subtle" theme="blue" size={size} className={className}>
            <House />
            {_("Working from home")}
        </Badge>
    )
}

/** Small house shown after a name in a list. Renders nothing unless the user is working from home today. */
export const WorkFromHomeIcon = ({ userID, className }: { userID: string; className?: string }) => {
    const isWorkingFromHome = useIsUserWorkingFromHome(userID)
    if (!isWorkingFromHome) return null

    return (
        <span role="img" aria-label={_("Working from home")} title={_("Working from home")} className={cn("shrink-0 text-ink-gray-5", className)}>
            <House className="size-3.5" aria-hidden="true" />
        </span>
    )
}
