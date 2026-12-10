export type Frame = "phone" | "desktop"

export type RecapParticipant = { user: string; full_name: string; image: string | null }

export type RecapThread = {
    thread: string
    title: string
    channel_name: string
    workspace: string
    replies: number
    participants: RecapParticipant[]
}

export type RecapPerson = {
    user: string
    full_name: string
    first_name: string
    channel: string
    image: string | null
    last_activity: string
    count: number
}

export type RecapChannel = {
    name: string
    channel_name: string
    type: string
    private: boolean
    count: number
}

export type RecapReaction = { emoji: string; is_custom: 0 | 1; count: number }

export type RecapMostReacted = {
    message: string
    text: string
    file: string | null
    channel_name: string | null
    in_direct_message: boolean
    count: number
    reactions: RecapReaction[]
}

export type RecapImage = { message: string; file: string }
export type RecapImages = { count: number; picks: RecapImage[] }

export type RecapLinks = {
    count: number
    sites: { provider: string; count: number }[]
    others: number
}

export type RecapPolls = { voted: number; with_majority: number; against_majority: number }

/** The personal keys and `viewed` are absent when `qualifies` is false. */
export type RecapData = {
    available: true
    year: number
    qualifies: boolean
    total_messages: number
    threads: RecapThread[]
    your_messages?: number
    people?: RecapPerson[]
    channel?: RecapChannel | null
    channels?: RecapChannel[]
    most_reacted?: RecapMostReacted | null
    images?: RecapImages | null
    links?: RecapLinks | null
    polls?: RecapPolls | null
    viewed?: boolean
}

export type YearRecap = { available: false } | { available: true; pending: true; year: number } | RecapData

/** What every sheet component receives; `live` is true from when the sheet is half in until it leaves the screen. */
export type SheetProps = { recap: RecapData; frame: Frame; live: boolean }
