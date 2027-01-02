import { ChevronDown } from "lucide-react"
import { Button } from "@components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@components/ui/dropdown-menu"
import _ from "@lib/translate"
import { callSession } from "@stores/calls/callSession"
import type { CallState } from "@stores/calls/callState"
import { isMicrophoneLocked, type ControlProps } from "./types"

export const MicrophoneMenu = ({ state, size }: ControlProps & { state: CallState }) => (
    <DropdownMenu onOpenChange={(open) => { if (open) callSession.refreshMicrophones() }}>
        <DropdownMenuTrigger asChild>
            <Button
                variant="subtle"
                size={size}
                isIconButton
                disabled={isMicrophoneLocked(state) || state.microphoneBusy}
                aria-label={_("Choose microphone")}
            >
                <ChevronDown />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-80">
            {state.microphones.length === 0 && <DropdownMenuItem disabled>{_("No microphone found")}</DropdownMenuItem>}
            <DropdownMenuRadioGroup value={state.microphoneID} onValueChange={callSession.selectMicrophone}>
                {state.microphones.map((microphone) => (
                    <DropdownMenuRadioItem key={microphone.id} value={microphone.id}>
                        <span className="truncate">{microphone.label}</span>
                    </DropdownMenuRadioItem>
                ))}
            </DropdownMenuRadioGroup>
        </DropdownMenuContent>
    </DropdownMenu>
)
