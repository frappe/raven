import { useEffect, useRef } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { FormControl, FormField, FormItem, FormLabel } from "@components/ui/form"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@components/ui/select"
import { useStatusUntilLabel } from "@components/common/StatusUntil"
import { StatusEndTimeDialog } from "@components/features/profile/StatusEndTimeDialog"
import { getStatusDurations } from "@lib/statusExpiry"
import _ from "@lib/translate"
import type { StatusFormValues } from "./statusForm"

/**
 * When the written status clears, shared by the desktop panel and the mobile sheet.
 * Disabled while the status is empty. A new or edited status does not clear, unless the
 * user picks a time themselves.
 */
export const ClearAfterField = ({ inline = false }: {
    /** A muted row tucked under the status input, label beside the value. */
    inline?: boolean
}) => {
    const { control, setValue, getValues, formState } = useFormContext<StatusFormValues>()
    const [customStatus, clearAfter, clearAfterAt] = useWatch({ control, name: ["custom_status", "clear_after", "clear_after_at"] })
    const untilLabel = useStatusUntilLabel(clearAfterAt)
    // Restored when the date picker closes without a pick.
    const beforePicking = useRef(clearAfter)
    // The person's own choice, even one equal to the seed, stops the text from moving it.
    const picked = useRef(false)

    const seededStatus = formState.defaultValues?.custom_status
    const seededClearAfter = formState.defaultValues?.clear_after
    // A changed seed (a reopen, or a save that changed the text or choice) lets edits move it again.
    useEffect(() => {
        picked.current = false
    }, [seededStatus, seededClearAfter])
    useEffect(() => {
        if (picked.current) return
        // Edited text is a new status. It does not take the old one's end time.
        const next = customStatus !== seededStatus ? "never" : (seededClearAfter ?? "never")
        // setValue notifies watchers even when the value is unchanged.
        if (getValues("clear_after") !== next) setValue("clear_after", next)
    }, [customStatus, seededStatus, seededClearAfter, getValues, setValue])

    useEffect(() => {
        if (clearAfter !== "custom") beforePicking.current = clearAfter
    }, [clearAfter])

    const hasStatus = Boolean(customStatus?.trim())

    return (
        <>
            <FormField
                control={control}
                name="clear_after"
                render={({ field }) => (
                    <FormItem className={inline ? "flex items-center gap-1" : undefined}>
                        <FormLabel className={inline ? "text-p-base text-ink-gray-6" : undefined}>{_("Clear after")}</FormLabel>
                        <Select
                            // Radix shows a blank trigger when the picked item mounts in the same render as the value.
                            key={untilLabel ? "with-end" : "no-end"}
                            // With no status there is nothing to clear.
                            value={hasStatus ? field.value : "never"}
                            disabled={!hasStatus}
                            onValueChange={(value) => {
                                picked.current = true
                                field.onChange(value)
                            }}
                        >
                            <FormControl>
                                <SelectTrigger variant={inline ? "ghost" : "subtle"} inputSize={inline ? "sm" : "md"} className={inline ? "h-9" : "w-56"}>
                                    <SelectValue />
                                </SelectTrigger>
                            </FormControl>
                            <SelectContent align="start">
                                {untilLabel && <SelectItem value="at">{untilLabel}</SelectItem>}
                                {getStatusDurations().map((duration) => (
                                    <SelectItem key={duration.id} value={duration.id}>
                                        {duration.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormItem>
                )}
            />
            <StatusEndTimeDialog
                // Open while "Choose date and time…" is selected; a pick replaces it with "at".
                open={clearAfter === "custom"}
                onClose={() => {
                    if (getValues("clear_after") === "custom") setValue("clear_after", beforePicking.current, { shouldDirty: true })
                }}
                title={_("Clear status after")}
                onPick={(endsAt) => {
                    picked.current = true
                    setValue("clear_after_at", endsAt, { shouldDirty: true })
                    setValue("clear_after", "at", { shouldDirty: true })
                }}
            />
        </>
    )
}
