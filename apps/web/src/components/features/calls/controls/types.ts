import type { ComponentProps } from "react"
import type { Button } from "@components/ui/button"
import type { CallState } from "@stores/calls/callState"

export interface ControlProps {
    size: ComponentProps<typeof Button>["size"]
    className?: string
}

/** The microphone can't change while joining or reconnecting. */
export const isMicrophoneLocked = (state: CallState) => state.phase !== "joined" || state.reconnecting
