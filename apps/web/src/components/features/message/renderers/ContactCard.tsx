import { BriefcaseBusinessIcon, GraduationCapIcon, HouseIcon, MailIcon, PhoneIcon, PrinterIcon, SmartphoneIcon, type LucideIcon } from "lucide-react"
import { Badge } from "@components/ui/badge"
import { contactLabel, contactLabelKind, type ContactField, type ContactLabelKind, type ContactPayload } from "@lib/contact"
import { ContactActions } from "./ContactActions"
import { ContactAvatar } from "./ContactAvatar"
import { ContactValue } from "./ContactValue"

type ContactCardProps = {
    contact: ContactPayload
    photoUrl?: string
}

/** A shared contact in the stream: the name with its actions, then every phone number and email. */
export const ContactCard = ({ contact, photoUrl }: ContactCardProps) => (
    <div data-media-root="" className="w-full max-w-xs py-1 sm:max-w-sm">
        <div className="flex flex-col gap-2 rounded-md border border-outline-gray-2 bg-surface-base p-3 dark:bg-surface-elevation-1">
            <div className="flex items-center gap-2">
                <ContactAvatar name={contact.name} photoUrl={photoUrl} size={28} />
                <span className="min-w-0 flex-1 truncate text-p-base font-medium text-ink-gray-8">{contact.name}</span>
                <ContactActions contact={contact} photoUrl={photoUrl} />
            </div>
            <div className="flex flex-col md:gap-1.5">
                {contact.phones.map((phone, index) => (
                    <ContactFieldRow key={`phone-${index}`} field={phone} kind="phone" />
                ))}
                {contact.emails.map((email, index) => (
                    <ContactFieldRow key={`email-${index}`} field={email} kind="email" />
                ))}
            </div>
        </div>
    </div>
)

/** One phone number or email, with its label when it has one. Rows are taller on a phone, for touch. */
const ContactFieldRow = ({ field, kind }: { field: ContactField; kind: "phone" | "email" }) => (
    <div className="flex min-h-9 items-center gap-2 text-p-sm md:min-h-0">
        {/* As wide as the avatar, so the icon sits centred under it and the value lines up with the name. */}
        <span className="flex w-7 shrink-0 justify-center text-ink-gray-5 [&>svg]:size-4">
            {kind === "phone" ? <PhoneIcon /> : <MailIcon />}
        </span>
        <ContactValue
            kind={kind}
            value={field.value}
            className="min-w-0 truncate text-ink-gray-8 outline-none focus-visible:underline"
        />
        {field.label && <ContactLabelBadge label={field.label} />}
    </div>
)

const LABEL_ICONS: Record<ContactLabelKind, LucideIcon> = {
    fax: PrinterIcon,
    mobile: SmartphoneIcon,
    work: BriefcaseBusinessIcon,
    home: HouseIcon,
    school: GraduationCapIcon,
}

/** A field's label, with an icon when the label is a common one such as Work or Home. */
const ContactLabelBadge = ({ label }: { label: string }) => {
    const kind = contactLabelKind(label)
    const Icon = kind ? LABEL_ICONS[kind] : null
    return (
        <Badge className="max-w-1/3">
            {Icon && <Icon />}
            <span className="truncate">{contactLabel(label)}</span>
        </Badge>
    )
}
