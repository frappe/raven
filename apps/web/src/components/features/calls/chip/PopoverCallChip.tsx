import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@components/ui/popover"
import { useCurrentCall } from "../hooks/useCurrentCall"
import { CallDetails } from "../panel/CallDetails"
import { CallChipView } from "./CallChipView"
import { ChipOpener } from "./ChipOpener"

/** The chip where there is no channel, and so no panel: it opens the call in a popover. */
export const PopoverCallChip = () => {
    const call = useCurrentCall()
    return (
        <Popover>
            <PopoverAnchor asChild>
                <div className="shrink-0">
                    <CallChipView
                        call={call}
                        showChannel
                        large={false}
                        opener={<PopoverTrigger asChild><ChipOpener /></PopoverTrigger>}
                    />
                </div>
            </PopoverAnchor>
            <PopoverContent align="end" className="flex max-h-(--radix-popover-content-available-height) w-72 flex-col p-0">
                <CallDetails call={call} />
            </PopoverContent>
        </Popover>
    )
}
