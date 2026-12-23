import { formatStatusUntil } from "@lib/statusExpiry"
import { fromServerDatetime } from "@lib/timeUtils"

/** A status end time as "Until 3:30 PM" / "Until Fri" / "Until 3 Dec", in the viewer's time format. */
export const useStatusUntilLabel = (endsAt: string | null | undefined): string | null => {
    return endsAt ? formatStatusUntil(fromServerDatetime(endsAt)) : null
}

export const StatusUntil = ({ endsAt, className }: { endsAt: string | null | undefined; className?: string }) => {
    const label = useStatusUntilLabel(endsAt)
    return label && <span className={className}>{label}</span>
}
