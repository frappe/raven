import { Button } from "@components/ui/button"
import _ from "@lib/translate"
import { callSession } from "@stores/calls/callSession"
import { LeaveIcon } from "./LeaveIcon"
import type { ControlProps } from "./types"

export const LeaveButton = ({ size, showLabel = false, className }: ControlProps & { showLabel?: boolean }) => (
    <Button
        variant="solid"
        theme="red"
        size={size}
        isIconButton={!showLabel}
        onClick={callSession.leave}
        aria-label={_("Leave the call")}
        className={className}
    >
        <LeaveIcon />
        {showLabel && _("Leave")}
    </Button>
)
