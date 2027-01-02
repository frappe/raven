import type { JoinGrant } from "@frappe/finch"

export type LiveCallParticipant = { user: string; connection: string }

/** A call someone is in right now, as the server describes it. */
export type LiveCall = {
    call: string
    channel_id: string
    started_at: string
    participants: LiveCallParticipant[]
}

/** What the server returns to join a call, and to renew access to it. */
export type CallGrant = {
    call: string
    channel_id: string
    grant: JoinGrant
}
