import { useContext, useState } from "react"
import { useForm } from "@lib/form"
import { FrappeConfig, FrappeContext, FrappeError, useFrappeUpdateDoc } from "frappe-react-sdk"
import { toast } from "sonner"
import { Button } from "@components/ui/button"
import {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@components/ui/dialog"
import { Form } from "@components/ui/form"
import { CheckboxFormField, PasswordField } from "@components/ui/form-elements"
import ErrorBanner, { errorResponseToast } from "@components/ui/error-banner"
import { useUserCookieData } from "@hooks/useUserCookieData"
import { hasRole } from "@lib/permissions"
import { getPushToken } from "@lib/push"
import { siteUrl } from "@lib/site"
import _ from "@lib/translate"

/** Lets the submit button live in the dialog footer, outside the <form>. */
const FORM_ID = "change-password-form"

type ChangePasswordForm = {
    new_password: string
    logout_all_sessions: 0 | 1
}

/**
 * Saves the new password on the user's own User document, as Desk's Change Password does.
 * Frappe checks the permission and the site's password policy on that save.
 */
const useChangePassword = () => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    const { name: user } = useUserCookieData()
    const { updateDoc, error, reset } = useFrappeUpdateDoc()
    const [loading, setLoading] = useState(false)

    const changePassword = async (values: ChangePasswordForm) => {
        setLoading(true)
        try {
            await updateDoc("User", user, values)
            if (!values.logout_all_sessions) return
            // Frappe ends other browser sessions only. This signs out the Raven app on other
            // devices too, and stops their push notifications.
            await call
                .post("raven.api.account.log_out_other_devices", { keep_push_token: getPushToken() })
                .catch((e: FrappeError) => errorResponseToast(_("Could not log out the Raven app on other devices"), e))
        } finally {
            setLoading(false)
        }
    }

    return { changePassword, loading, error, reset }
}

/** Opened from Settings → Profile. Not offered in the mobile app. */
const ChangePasswordDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
    const request = useChangePassword()

    // Stays open while the change runs, so its outcome is never lost. The close after a save
    // calls onOpenChange directly: it runs before `loading` re-renders as false.
    const setOpen = (next: boolean) => {
        if (request.loading) return
        if (next) request.reset()
        onOpenChange(next)
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {/* Anchored near the top, so an error line grows it downward instead of shifting it. */}
            <DialogContent className="sm:max-w-md top-[20vh] translate-y-0 max-h-[75vh]">
                <DialogHeader>
                    <DialogTitle>{_("Change password")}</DialogTitle>
                    <DialogDescription>{_("You'll stay logged in on this device.")}</DialogDescription>
                </DialogHeader>
                <DialogBody>
                    {open && <ChangePasswordFormBody request={request} onSaved={() => onOpenChange(false)} />}
                </DialogBody>
                <DialogFooter>
                    <DialogClose asChild>
                        <Button size="md" type="button" variant="outline" disabled={request.loading}>{_("Cancel")}</Button>
                    </DialogClose>
                    <Button size="md" type="submit" form={FORM_ID} variant="solid" loading={request.loading} loadingText={_("Changing")}>
                        {/* Not a bare "Change": Frappe translates that word as money in several languages. */}
                        {_("Change password")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const ChangePasswordFormBody = ({ request, onSaved }: { request: ReturnType<typeof useChangePassword>; onSaved: VoidFunction }) => {
    // The site may always log out other devices; then the box shows that instead of offering a choice.
    const logoutForced = window.frappe?.boot?.raven_logout_on_password_reset === 1
    // Only a System Manager can change System Settings.
    const canChangeSetting = logoutForced && hasRole("System Manager")
    const form = useForm<ChangePasswordForm>({
        defaultValues: { new_password: "", logout_all_sessions: 1 },
    })
    const { changePassword, error } = request

    const onSubmit = (values: ChangePasswordForm) => {
        changePassword(values)
            .then(() => {
                toast.success(_("Password changed"))
                onSaved()
            })
            .catch(() => {
                // Shown in the banner.
            })
    }

    return (
        <Form {...form}>
            <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
                {error && <ErrorBanner error={error} />}
                <PasswordField
                    name="new_password"
                    label={_("New password")}
                    isRequired
                    rules={{ required: _("New password is required") }}
                    inputProps={{ autoComplete: "new-password" }}
                />
                <CheckboxFormField
                    name="logout_all_sessions"
                    label={_("Log out of other devices")}
                    readOnly={logoutForced}
                    formDescription={logoutForced && (
                        <>
                            {_("Enabled site-wide.")}{" "}
                            {canChangeSetting && (
                                <a href={siteUrl("/app/system-settings#password_tab")} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink-gray-8">
                                    {_("Change in System Settings")}
                                </a>
                            )}
                        </>
                    )}
                />
            </form>
        </Form>
    )
}

export default ChangePasswordDialog
