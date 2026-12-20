export type Frame = "phone" | "desktop"

export type RecapParticipant = { user: string; full_name: string; image: string | null }

export type RecapThread = {
    thread: string
    title: string
    channel_name: string
    replies: number
    participants: RecapParticipant[]
}

export type RecapPerson = {
    user: string
    full_name: string
    first_name: string
    image: string | null
    last_activity: string
    count: number
}

/** One of the site's top senders, with their message count. */
export type RecapSender = Pick<RecapPerson, "user" | "full_name" | "image" | "count">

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

/** `owner` and `creation` are what the media viewer shows; a recap built before they were stored has neither. */
export type RecapImage = { message: string; file: string; owner?: string; creation?: string; width?: number | null; height?: number | null }
export type RecapImages = { count: number; picks: RecapImage[] }

export type RecapLinks = {
    count: number
    sites: { provider: string; count: number }[]
    others: number
}

export type RecapPolls = { voted: number; with_majority: number; against_majority: number }

/** One of the year's most voted polls. `leading` is its top option, absent on a tie. */
export type RecapTopPoll = {
    poll: string
    /** The message the poll was posted in. */
    message?: string
    question: string
    votes: number
    channel_name: string
    leading: { option: string; votes: number } | null
}

/** A post on X shared in the memes channel, as its link preview holds it. */
export type RecapPost = { url: string; author: string | null; text: string; image: string | null }
/** A meme is a picture, or a post when `post` is set. A post has no file. */
export type RecapMeme = Omit<RecapImage, "file"> & { file: string | null; reactions: number; post?: RecapPost | null }
/** The most-reacted images of the memes channel. */
export type RecapMemes = { channel_name: string; picks: RecapMeme[] }

/** `image` is the cover from the link's preview. */
export type RecapSong = { url: string; provider: string; title: string | null; image?: string | null; reactions: number; shares: number }
/** The top music links of the music channel. */
export type RecapMusic = { channel_name: string; links: RecapSong[] }

/** Where the recap is used: the phone layout or the desktop one. The banner is dismissed on each separately. */
export type RecapDevice = "web" | "mobile"

/** The personal keys, `viewed` and `dismissed` are absent when `qualifies` is false. */
export type RecapData = {
    available: true
    year: number
    qualifies: boolean
    total_messages: number
    /** The busiest threads the viewer can read. */
    threads: RecapThread[]
    /** The busiest threads the viewer is a member of; empty when they are the same as `threads`. */
    your_threads?: RecapThread[]
    top_polls?: RecapTopPoll[]
    /** The people who sent the most messages on the site. */
    top_senders?: RecapSender[]
    memes?: RecapMemes | null
    music?: RecapMusic | null
    your_messages?: number
    people?: RecapPerson[]
    channels?: RecapChannel[]
    most_reacted?: RecapMostReacted | null
    images?: RecapImages | null
    links?: RecapLinks | null
    polls?: RecapPolls | null
    viewed?: boolean
    dismissed?: Record<RecapDevice, boolean>
}

/** Unavailable outside the recap window, and inside it until the nightly job has built this user's recap. */
export type YearRecap = { available: false } | RecapData

/** What every sheet component receives; `live` is true from when the sheet is half in until it leaves the screen. */
export type SheetProps = { recap: RecapData; frame: Frame; live: boolean }
