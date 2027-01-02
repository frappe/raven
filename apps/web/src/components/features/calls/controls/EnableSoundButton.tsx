import { VolumeX } from "lucide-react"
import { Button } from "@components/ui/button"
import _ from "@lib/translate"
import { callSession } from "@stores/calls/callSession"
import type { ControlProps } from "./types"

/** Shown when the browser blocked the others' audio until a click. */
export const EnableSoundButton = ({ size, showLabel = false, className }: ControlProps & { showLabel?: boolean }) => (
    <Button
        variant="solid"
        size={size}
        isIconButton={!showLabel}
        onClick={callSession.enableSound}
        aria-label={_("Enable sound")}
        title={_("Enable sound")}
        className={className}
    >
        <VolumeX />
        {showLabel && _("Enable sound")}
    </Button>
)
