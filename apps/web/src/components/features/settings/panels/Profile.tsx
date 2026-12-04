import { useState } from "react"
import { useForm } from "@lib/form"
import { SAVE_TOAST_ID } from "@lib/toast"
import useSaveHotkey from "@hooks/useSaveHotkey"
import { useIsMobile } from "@hooks/use-mobile"
import { FrappeError, useFrappeUpdateDoc } from "frappe-react-sdk"
import { toast } from "sonner"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import type { RavenUser } from "@raven/types/Raven/RavenUser"
import { getStatusIndicatorColor } from "@components/features/message/UserAvatar"
import { ProfileImageMenu } from "@components/features/profile/ProfileImageMenu"
import ChangePasswordDialog from "@components/features/profile/ChangePasswordDialog"
import { Button } from "@components/ui/button"
import { Form } from "@components/ui/form"
import { DataField, SelectFormField } from "@components/ui/form-elements"
import { SelectItem } from "@components/ui/select"
import {
    SettingsPanelContent,
    SettingsPanelDescription,
    SettingsPanelHeader,
    SettingsPanelTitle,
} from "@components/ui/settings-dialog"
import { errorResponseToast } from "@components/ui/error-banner"
import { cn } from "@lib/utils"
import _ from "@lib/translate"

/** Lets the Save button live in the panel HEADER, outside the <form>. */
const FORM_ID = "settings-profile-form"

const statusOptions = () => [
    { value: "Available", label: _("Available") },
    { value: "Away", label: _("Away") },
    { value: "Do not disturb", label: _("Do not disturb") },
    { value: "Invisible", label: _("Invisible") },
] as const

type ProfileFormValues = {
    full_name: string
    availability_status: string
    custom_status: string
    contact_number: string
}

/**
 * Desktop Profile panel (v2's UserProfile page + the phone number field).
 * Mobile edits the same fields through EditProfileDrawer — same wire format:
 * one frappe.client.set_value on the Raven User, then my_profile revalidates.
 * The panel mounts fresh each time its tab opens (Radix Tabs unmounts inactive
 * panels), so seeding the form via defaultValues is enough — no reset effects.
 */
const Profile = () => {
    const { myProfile } = useCurrentRavenUser()

    // my_profile is warm from boot in practice; the guard covers a cold cache
    if (!myProfile) return null

    return <ProfileForm myProfile={myProfile} />
}

const ProfileForm = ({ myProfile }: { myProfile: RavenUser }) => {
    const { mutate } = useCurrentRavenUser()
    const { updateDoc } = useFrappeUpdateDoc()

    const form = useForm<ProfileFormValues>({
        defaultValues: {
            full_name: myProfile.full_name ?? "",
            availability_status: myProfile.availability_status ?? "",
            custom_status: myProfile.custom_status ?? "",
            contact_number: myProfile.contact_number ?? "",
        },
    })

    const onSubmit = async (values: ProfileFormValues) => {
        updateDoc("Raven User", myProfile.name, {
            full_name: values.full_name,
            availability_status: values.availability_status,
            custom_status: values.custom_status,
            contact_number: values.contact_number,
        })
            .then(() => {
                toast.success(_("Profile updated"), { id: SAVE_TOAST_ID })
                mutate()
                // The saved values become the new PRISTINE state (Save disables
                // again) — via keepValues, which only swaps the defaults under
                // the untouched inputs. A full reset(values) rewires the mounted
                // controlled fields, and typing after it stopped registering:
                // keystrokes fired input events but the controllers snapped the
                // value back every time. keepValues never touches the fields, so
                // there is nothing to rewire.
                form.reset(values, { keepValues: true })
            }).catch((e) => {
                errorResponseToast(_("Could not update profile"), e as FrappeError, { id: SAVE_TOAST_ID })
            })
    }

    // Same gate as the Save button: nothing to save, or a save in flight, is a no-op.
    useSaveHotkey(() => {
        if (form.formState.isDirty && !form.formState.isSubmitting) form.handleSubmit(onSubmit)()
    })

    return (
        <>
            <SettingsPanelHeader
                actions={
                    <Button
                        type="submit"
                        form={FORM_ID}
                        size="sm"
                        loading={form.formState.isSubmitting}
                        loadingText={_("Saving")}
                        disabled={!form.formState.isDirty}
                    >
                        {_("Save")}
                    </Button>
                }
            >
                <SettingsPanelTitle>{_("Profile")}</SettingsPanelTitle>
                <SettingsPanelDescription>{_("Manage your Raven profile")}</SettingsPanelDescription>
            </SettingsPanelHeader>

            <SettingsPanelContent>
                <div className="flex w-full flex-col gap-6 py-2">
                    {/* Tapping the avatar opens the upload / remove photo menu — the
                        same component the mobile profile page uses. Photo changes
                        apply immediately (not part of the form's save). */}
                    <div className="flex items-center justify-center rounded-lg bg-surface-gray-1 dark:bg-surface-gray-2 py-6">
                        <ProfileImageMenu />
                    </div>

                    <Form {...form}>
                        <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
                            <DataField
                                name="full_name"
                                label={_("Full name")}
                                isRequired
                                rules={{
                                    required: _("Name is required"),
                                    maxLength: { value: 140, message: _("Name cannot be more than 140 characters.") },
                                }}
                            />

                            <SelectFormField name="availability_status" label={_("Availability")}>
                                {statusOptions().map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        <span className="flex items-center gap-2">
                                            <span className={cn("size-2 rounded-full", getStatusIndicatorColor(option.value))} />
                                            {option.label}
                                        </span>
                                    </SelectItem>
                                ))}
                            </SelectFormField>

                            <DataField
                                name="custom_status"
                                label={_("Status")}
                                formDescription={_("Share what you are up to")}
                                inputProps={{ placeholder: _("e.g. Out of office") }}
                                rules={{
                                    maxLength: { value: 140, message: _("Status cannot be more than 140 characters.") },
                                }}
                            />

                            <DataField
                                name="contact_number"
                                label={_("Phone")}
                                formDescription={_("Shown on your profile")}
                                inputProps={{ placeholder: "+91 9999 999 999", type: "tel" }}
                            />
                        </form>
                    </Form>

                    <PasswordRow />
                </div>
            </SettingsPanelContent>
        </>
    )
}

const PasswordRow = () => {
    const [open, setOpen] = useState(false)
    const isMobile = useIsMobile()
    const passwordLogin = window.frappe?.boot?.raven_password_login !== 0
    // Not on phones or in the mobile app: there the password is changed from a browser.
    if (!passwordLogin || isMobile || import.meta.env.VITE_NATIVE) return null

    return (
        <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
                <span className="text-p-sm-medium text-ink-gray-7">{_("Password")}</span>
                <span className="text-p-sm text-ink-gray-6">{_("Change the password you sign in with")}</span>
            </div>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>{_("Change password")}</Button>
            <ChangePasswordDialog open={open} onOpenChange={setOpen} />
        </div>
    )
}

export default Profile
