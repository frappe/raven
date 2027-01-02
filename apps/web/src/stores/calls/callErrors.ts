import type { CallError, EndReason } from "@frappe/finch"
import type { FrappeError } from "frappe-react-sdk"
import { micErrorKind } from "@components/features/ChatInput/recordingFormat"
import { getErrorMessage } from "@lib/frappe"
import _ from "@lib/translate"

type FinchError = (Partial<CallError> & { cause?: unknown }) | null | undefined

/** The browser's or the server's own error, which Finch wraps. */
const causeOf = (error: unknown): unknown => (error as FinchError)?.cause ?? error

/** True when the user left before an action was done, so there is nothing to tell. */
export const isCancelled = (error: unknown): boolean => (error as FinchError)?.code === "cancelled"

/**
 * True when the server answered no, so trying again cannot help. Not for 417:
 * the server also answers that when it could not reach Flock for a moment.
 */
export const isRefusal = (error: unknown): boolean =>
    [403, 404, 410].includes((error as Partial<FrappeError> | null)?.httpStatus ?? 0)

/** Why the call ended without the user asking for it. */
export const endedMessage = (reason: EndReason): string => {
    switch (reason) {
        case "removed":
        case "banned":
            return _("You were removed from the call.")
        case "session_ended":
        case "room_ended":
            return _("The call has ended.")
        case "access_expired":
            return _("You can no longer stay in this call.")
        case "moved_to_another_client":
            return _("You joined the call somewhere else.")
        default:
            return _("You lost the connection to the call.")
    }
}

export const joinFailedMessage = (error: unknown): string => {
    if ((error as FinchError)?.detail === "room_full") return _("This call is full.")
    const serverError = causeOf(error) as Partial<FrappeError> | null
    const reason = serverError?._server_messages ? getErrorMessage(serverError as FrappeError) : ""
    return reason || _("Could not join the call. Please try again.")
}

export const microphoneMessage = (error: unknown): string => {
    switch (micErrorKind(causeOf(error))) {
        case "blocked":
            return _("Microphone access is blocked. You are in the call, but muted.")
        case "missing":
            return _("No microphone found. You are in the call, but muted.")
        case "busy":
            return _("Your microphone is in use by another app.")
        default:
            return _("Could not use your microphone.")
    }
}
