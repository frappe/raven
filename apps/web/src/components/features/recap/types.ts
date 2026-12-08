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
    channel_name: string
    in_direct_message: boolean
    count: number
    reactions: RecapReaction[]
}

export type RecapImage = { message: string; file: string; blurhash: string | null }
export type RecapImages = { count: number; recent: RecapImage[] }

export type RecapLinks = {
    count: number
    sites: { provider: string; count: number }[]
    others: number
}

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
    viewed?: boolean
}

export type YearRecap = { available: false } | { available: true; pending: true; year: number } | RecapData

/** What every sheet component receives. */
export type SheetProps = { recap: RecapData; frame: Frame }
