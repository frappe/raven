import { useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { getDefaultStore, useSetAtom } from "jotai"
import { MessageSquare, UserPlus, UserRound } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@components/ui/button"
import { DesktopTooltip } from "@components/features/ChatInput/DesktopTooltip"
import { settingsDialogOpenTab } from "@components/features/settings/settingsDialogAtom"
import { useCreateDM } from "@hooks/useCreateDM"
import { useIsMobile } from "@hooks/use-mobile"
import type { ContactPayload } from "@lib/contact"
import type { ContactUser } from "@lib/contactUser"
import _ from "@lib/translate"
import { channelDrawerAtom, pollDrawerAtom } from "@utils/channelAtoms"
import { hasNativePlugin } from "../../../../native/platform"
import { saveContact } from "../../../../native/contacts"
import { useContactUser } from "./useContactUser"

type ContactActionsProps = {
    contact: ContactPayload
    photoUrl?: string
}

/** The card's actions: reach the Raven user behind the contact, and save it on a phone. */
export const ContactActions = ({ contact, photoUrl }: ContactActionsProps) => {
    const contactUser = useContactUser(contact)
    const canSave = hasNativePlugin("RavenContacts")
    if (!contactUser && !canSave) return null

    return (
        <div className="flex shrink-0 items-center gap-1">
            {contactUser && <UserActions contactUser={contactUser} />}
            {canSave && <SaveContactAction contact={contact} photoUrl={photoUrl} />}
        </div>
    )
}

type ActionButtonProps = {
    label: string
    disabled?: boolean
    onClick: () => void
    children: ReactNode
}

const ActionButton = ({ label, children, ...props }: ActionButtonProps) => (
    <DesktopTooltip label={label}>
        <Button variant="ghost" size="sm" isIconButton className="max-md:size-9" aria-label={label} {...props}>
            {children}
        </Button>
    </DesktopTooltip>
)

/** Opens a user's profile. */
const useViewProfile = () => {
    const isMobile = useIsMobile()
    const navigate = useNavigate()
    const setSettingsTab = useSetAtom(settingsDialogOpenTab)
    const { createDM } = useCreateDM()

    return ({ user, isSelf }: ContactUser) => {
        // Your own profile: the Profile page on mobile, the Profile settings tab on desktop.
        if (isSelf) {
            if (isMobile) navigate("/profile")
            else setSettingsTab("profile")
            return
        }
        // Someone else's profile is their DM's details drawer, which the DM header's View profile opens too.
        void createDM(user.name).then((channel) => {
            if (!channel) return
            getDefaultStore().set(channelDrawerAtom(channel), "files")
            getDefaultStore().set(pollDrawerAtom(channel), null)
        })
    }
}

const UserActions = ({ contactUser }: { contactUser: ContactUser }) => {
    const { createDM } = useCreateDM()
    const viewProfile = useViewProfile()
    const { user, isSelf } = contactUser

    return (
        <>
            {!isSelf && (
                // Names the Raven user, which can differ from the contact's own name.
                <ActionButton label={_("Message {0}", [user.full_name || user.name])} onClick={() => void createDM(user.name)}>
                    <MessageSquare />
                </ActionButton>
            )}
            <ActionButton label={_("View profile")} onClick={() => viewProfile(contactUser)}>
                <UserRound />
            </ActionButton>
        </>
    )
}

const SaveContactAction = ({ contact, photoUrl }: ContactActionsProps) => {
    const [saving, setSaving] = useState(false)
    const save = () => {
        if (saving) return
        setSaving(true)
        // The system editor shows whether it saved; Cancel there must not read as success here.
        void saveContact(contact, photoUrl)
            .catch(() => toast.error(_("Couldn't save the contact. Try again.")))
            .finally(() => setSaving(false))
    }

    return (
        <ActionButton label={_("Save to contacts")} disabled={saving} onClick={save}>
            <UserPlus />
        </ActionButton>
    )
}
