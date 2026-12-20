import { useMemo, type ReactNode } from "react"
import { fileSrc } from "@hooks/useFileSrc"
import { parseContactJson } from "@lib/contact"
import type { Message } from "@raven/types/common/Message"
import { ContactCard } from "./ContactCard"

/** A Contact message: the card, with the contact's details and actions in it. */
export const MessageContact = ({ message, fallback }: { message: Message; fallback: ReactNode }) => {
    // Parsed once per payload; MessageContent renders this for every visible card.
    const contact = useMemo(() => parseContactJson(message.json), [message.json])
    const file = message.message_type === "Contact" ? message.file : undefined

    if (!contact) return fallback

    return (
        <div data-message-id={message.name}>
            <ContactCard contact={contact} photoUrl={file ? fileSrc(file) : undefined} />
        </div>
    )
}
