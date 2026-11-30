import { CheckIcon, CircleDot } from "lucide-react"
import {
    DropdownMenuItem,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "@components/ui/dropdown-menu"
import { getStatusIndicatorColor } from "@components/features/message/UserAvatar"
import { useStatusUntilLabel } from "@components/common/StatusUntil"
import { availabilityOptions, useSetAvailability, type AvailabilityStatus } from "@hooks/useSetAvailability"
import { durationEndsAt, getAvailabilityDurations } from "@lib/statusExpiry"
import { cn } from "@lib/utils"
import _ from "@lib/translate"

/**
 * Quick availability switcher, one hover away from the avatar. Available sets at once;
 * Away, Do not disturb and Invisible each open their durations. "Choose date and time…"
 * is handed up, since its dialog must outlive this menu.
 */
export const StatusSubMenu = ({ onChooseEnd }: { onChooseEnd: (availability: AvailabilityStatus) => void }) => {
    const { availability, endsAt, setAvailability } = useSetAvailability()
    const until = useStatusUntilLabel(endsAt)

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger>
                <CircleDot />
                <span>{_("Status")}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
                {availabilityOptions().map((option) => {
                    const isCurrent = availability === option.value
                    const label = (
                        <>
                            <span className={cn("size-2 shrink-0 rounded-full", getStatusIndicatorColor(option.value))} />
                            <span className="flex flex-1 flex-col">
                                <span>{option.label}</span>
                                {isCurrent && until && <span className="text-xs text-ink-gray-5">{until}</span>}
                            </span>
                            {isCurrent && <CheckIcon className="size-4 shrink-0" aria-label={_("Current")} />}
                        </>
                    )

                    if (option.value === "Available") {
                        return (
                            <DropdownMenuItem key={option.value} onSelect={() => setAvailability(option.value)}>
                                {label}
                            </DropdownMenuItem>
                        )
                    }

                    return (
                        <DropdownMenuSub key={option.value}>
                            {/* One suffix per row, as in frappe-ui: the check takes the chevron's place. */}
                            <DropdownMenuSubTrigger className={cn(isCurrent && "[&>svg:last-child]:hidden")}>{label}</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {getAvailabilityDurations().map((duration) => (
                                    <DropdownMenuItem
                                        key={duration.id}
                                        onSelect={() =>
                                            duration.id === "custom"
                                                ? onChooseEnd(option.value)
                                                : setAvailability(option.value, durationEndsAt(duration.id))
                                        }
                                    >
                                        {duration.label}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    )
                })}
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}
