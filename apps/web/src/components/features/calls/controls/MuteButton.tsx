import { Mic, MicOff } from "lucide-react"
import { Button } from "@components/ui/button"
import _ from "@lib/translate"
import { callSession } from "@stores/calls/callSession"
import type { CallState } from "@stores/calls/callState"
import { isMicrophoneLocked, type ControlProps } from "./types"

interface MuteButtonProps extends ControlProps {
    state: CallState
    variant: "ghost" | "subtle"
}

export const MuteButton = ({ state, size, variant, className }: MuteButtonProps) => (
    <Button
        variant={variant}
        theme={state.muted && state.phase === "joined" && !state.microphoneBusy ? "red" : "gray"}
        size={size}
        isIconButton
        disabled={isMicrophoneLocked(state)}
        loading={state.microphoneBusy}
        onClick={callSession.toggleMute}
        aria-label={state.muted ? _("Unmute microphone") : _("Mute microphone")}
        className={className}
    >
        {state.muted ? <MicOff /> : <Mic />}
    </Button>
)
