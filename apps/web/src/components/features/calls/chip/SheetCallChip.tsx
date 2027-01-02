import { useState } from "react"
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@components/ui/drawer"
import { useNavigateFromDrawer } from "@hooks/useNavigateFromDrawer"
import _ from "@lib/translate"
import { useCurrentCall } from "../hooks/useCurrentCall"
import { CallDetails } from "../panel/CallDetails"
import { CallChipView } from "./CallChipView"
import { ChipOpener } from "./ChipOpener"

/** The chip on mobile. It opens the call in a bottom sheet. */
export const SheetCallChip = ({ channelID }: { channelID?: string }) => {
    const call = useCurrentCall()
    const [open, setOpen] = useState(false)
    const navigateFromSheet = useNavigateFromDrawer(() => setOpen(false))
    const showChannel = call.channel.id !== channelID

    return (
        <>
            <CallChipView call={call} showChannel={showChannel} large opener={<ChipOpener onClick={() => setOpen(true)} />} />
            <Drawer open={open} onOpenChange={setOpen}>
                <DrawerContent className="max-h-[85dvh]">
                    <DrawerTitle className="sr-only">{_("Current call")}</DrawerTitle>
                    <DrawerDescription className="sr-only">{_("People in the call")}</DrawerDescription>
                    <CallDetails
                        call={call}
                        large
                        onOpenChannel={({ href }) => navigateFromSheet(Promise.resolve(showChannel ? href : null))}
                    />
                </DrawerContent>
            </Drawer>
        </>
    )
}
