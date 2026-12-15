import _ from "./translate"

/** One shared phone number or email address, with an optional label. */
export type ContactField = { value: string; label?: string }

/** A shared contact's payload, stored in the message's `json`. */
export type ContactPayload = { name: string; phones: ContactField[]; emails: ContactField[] }

const isField = (item: unknown): item is ContactField =>
    !!item && typeof (item as ContactField).value === "string"

const fields = (value: unknown): ContactField[] => (Array.isArray(value) ? value.filter(isField) : [])

/** A contact's `json` (object, or string from a fetch); null unless it has a name and a phone or email. */
// The server sanitises the payload on insert; this only guards the shape.
export const parseContactJson = (json: unknown): ContactPayload | null => {
    let value = json
    if (typeof value === "string") {
        try {
            value = JSON.parse(value)
        } catch {
            return null
        }
    }
    const { name, phones, emails } = (value ?? {}) as Record<string, unknown>
    if (typeof name !== "string" || !name) return null
    const contact = { name, phones: fields(phones), emails: fields(emails) }
    return contact.phones.length || contact.emails.length ? contact : null
}

// The labels stored in English. Read at render, so they translate after boot.
const knownLabels = (): Record<string, string> => ({
    Mobile: _("Mobile"),
    // "Home" alone is the app's home tab, which is another word in most languages.
    Home: _("Home", undefined, "Contact label"),
    Work: _("Work"),
    Main: _("Main"),
    Other: _("Other"),
    Fax: _("Fax"),
    Pager: _("Pager"),
})

/** A known label in the reader's language. Any other label shows as the sender wrote it. */
export const contactLabel = (label?: string): string | undefined => (label ? knownLabels()[label] ?? label : undefined)

export type ContactLabelKind = "fax" | "mobile" | "work" | "home" | "school"

// Checked in order, so "Work fax" is a fax.
const LABEL_KINDS: [ContactLabelKind, RegExp][] = [
    ["fax", /\bfax\b/i],
    ["mobile", /\b(mobile|cell|iphone)\b/i],
    ["work", /\b(work|office|business|company)\b/i],
    ["home", /\b(home|house)\b/i],
    ["school", /\b(school|college|university)\b/i],
]

/** A guess at what a label is for, from common English words. Any other label gives undefined. */
export const contactLabelKind = (label?: string): ContactLabelKind | undefined =>
    label ? LABEL_KINDS.find(([, pattern]) => pattern.test(label))?.[0] : undefined

/** First letters of the first and last word, uppercased. */
export const contactInitials = (name: string): string => {
    const words = name.trim().split(/\s+/).filter(Boolean)
    if (!words.length) return ""
    const chosen = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]]
    return chosen.map((word) => String.fromCodePoint(word.codePointAt(0)!)).join("").toUpperCase()
}

/** A call or mail link that only ever dials or addresses `value`: no extra headers or body. */
export const contactHref = (kind: "phone" | "email", value: string): string =>
    kind === "phone" ? `tel:${value.replace(/[^\d+*#,;]/g, "")}` : `mailto:${encodeURIComponent(value)}`
