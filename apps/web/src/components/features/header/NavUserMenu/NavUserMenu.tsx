import { LogOut, Bell, SettingsIcon, Loader2, CreditCard, Sparkles } from "lucide-react"
import { useLogout } from "@hooks/useLogout"
import { UserAvatar } from "@components/features/message/UserAvatar"
import { Button } from "@components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@components/ui/dropdown-menu"
import type { AvailabilityStatus } from "@hooks/useSetAvailability"
import { StatusSubMenu } from "./StatusSubMenu"
import { AvailabilityEndTimeDialog } from "@components/features/profile/StatusEndTimeDialog"
import { Tooltip, TooltipContent, TooltipTrigger } from "@components/ui/tooltip"
import _ from "@lib/translate"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import { useUserCookieData } from "@hooks/useUserCookieData"
import { useMemo, useState } from "react"
import { UserData } from "@db"
import { useSetAtom } from "jotai"
import { settingsDialogOpenTab } from "@components/features/settings/settingsDialogAtom"
import { disablePush, enablePush, isPushEnabled } from "@lib/push"
import { toast } from "sonner"
import { getErrorMessage } from "@lib/frappe"
import { FrappeError } from "frappe-react-sdk"
import { useIsPushNotificationEnabled } from "@hooks/fetchers/useIsPushNotificationEnabled"
import { Spinner } from "@components/ui/spinner"
import { useCloudSettings } from "@hooks/useCloudSettings"
import { useRecapEntry, useRecapHint } from "@hooks/useYearRecap"
import { Link } from "react-router-dom"

/** Keeps the text the tooltip opened with: the recap hint can end while the tooltip fades out. */
const TooltipText = ({ text }: { text: string }) => {
    const [openedWith] = useState(text)
    return <p>{openedWith}</p>
}

const NavUserMenu = () => {

    const setOpenSettingsDialog = useSetAtom(settingsDialogOpenTab)

    const { myProfile } = useCurrentRavenUser()

    const userCookieData = useUserCookieData()

    const userData: UserData = useMemo(() => {
        if (myProfile) {
            return myProfile
        }
        return {
            name: userCookieData.name,
            email: window.frappe?.boot?.user?.email,
            full_name: userCookieData.full_name,
            user_image: userCookieData.user_image,
            type: 'User',
            availability_status: '',
            custom_status: '',
            enabled: 1,
            first_name: userCookieData.full_name?.split(' ')?.[0],
        }
    }, [myProfile, userCookieData])

    const { logout, isLoggingOut } = useLogout()

    const recapEntry = useRecapEntry()
    // After the recap banner is dismissed, the avatar's tooltip opens by itself to say where the recap is.
    const recapHint = useRecapHint()
    const [tooltipOpen, setTooltipOpen] = useState(false)

    const isPushAvailable = useIsPushNotificationEnabled()

    // Only on a Frappe Cloud site, and only for users who may manage it (boot decides).
    const { available: canManageBilling, opening: openingBilling, open: openBilling } = useCloudSettings()
    const manageBilling = () =>
        openBilling().catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : _("Could not open Cloud Settings")),
        )

    // Source of truth for "enabled on this device" is the stored FCM token (lib/push).
    const [pushOn, setPushOn] = useState<boolean>(() => isPushEnabled())
    // Owned here, not by the status submenu, which closes with the menu. The dialog opens once
    // the menu has refocused the avatar, so closing the dialog returns focus there.
    const [pendingEndFor, setPendingEndFor] = useState<AvailabilityStatus | null>(null)
    const [choosingEndFor, setChoosingEndFor] = useState<AvailabilityStatus | null>(null)

    const togglePush = (next: boolean) => {
        if (next) {
            toast.promise(
                enablePush().then((granted) => {
                    if (!granted) { setPushOn(false); throw new Error(_("Permission denied for push notifications")) }
                    setPushOn(true)
                }),
                { loading: _("Enabling…"), success: _("Push notifications enabled"), error: (e: Error) => e.message },
            )
        } else {
            disablePush()
                .then(() => { setPushOn(false); toast.info(_("Push notifications disabled")) })
                .catch((e: unknown) => toast.error(_("There was an error"), { description: getErrorMessage(e as FrappeError) }))
        }
    }

    return (
        <>
            <DropdownMenu onOpenChange={(open) => { if (open) recapHint.hide() }}>
                {/* The button is the tooltip's anchor: UserAvatar takes no ref. */}
                <Tooltip open={tooltipOpen || recapHint.shown} onOpenChange={setTooltipOpen}>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" isIconButton>
                                <UserAvatar user={userData} size="md" className="rounded-lg" showStatusIndicator={true} showBotIndicator={false} addColoredFallback={false} />
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                        <TooltipText text={recapHint.shown ? _("You can view your recap here") : _("Your Profile")} />
                    </TooltipContent>
                </Tooltip>
                <DropdownMenuContent
                    className="w-[--radix-dropdown-menu-trigger-width] min-w-56"
                    side="right"
                    align="end"
                    sideOffset={12}
                    collisionPadding={16}
                    onCloseAutoFocus={() => {
                        if (!pendingEndFor) return
                        setChoosingEndFor(pendingEndFor)
                        setPendingEndFor(null)
                    }}
                >
                    <DropdownMenuLabel className="p-0 font-normal">
                        <div className="flex items-center gap-2 p-1.5 text-start text-sm">
                            <UserAvatar user={userData} size="md" className="rounded-lg" showStatusIndicator={true} showBotIndicator={false} addColoredFallback={false} />
                            <div className="flex flex-col gap-0.5 text-start text-sm">
                                <span className="truncate font-semibold text-ink-gray-8">{userData.full_name}</span>
                                <span className="truncate text-xs text-ink-gray-5">{userData.email}</span>
                            </div>
                        </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <StatusSubMenu onChooseEnd={setPendingEndFor} />
                    {recapEntry.link && recapEntry.year && <DropdownMenuItem asChild>
                        <Link to="/recap">
                            <Sparkles />
                            <span>{_("Your {0} recap", [String(recapEntry.year)])}</span>
                        </Link>
                    </DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => setOpenSettingsDialog("profile")}>
                        <SettingsIcon />
                        <span>{_("Settings")}</span>
                    </DropdownMenuItem>
                    {canManageBilling && <DropdownMenuItem disabled={openingBilling} onClick={manageBilling}>
                        <CreditCard />
                        <span>{_("Manage Billing")}</span>
                    </DropdownMenuItem>}
                    {isPushAvailable && <DropdownMenuItem onClick={() => togglePush(!pushOn)}>
                        <Bell />
                        <span>{pushOn ? _("Disable Notifications") : _("Enable Notifications")}</span>
                    </DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    {/* preventDefault keeps the menu open (spinner visible) while logout
                        runs; success hard-redirects to /login, failure toasts. */}
                    <DropdownMenuItem
                        variant="destructive"
                        disabled={isLoggingOut}
                        onSelect={(e) => { e.preventDefault(); logout() }}
                    >
                        {isLoggingOut ? <Spinner /> : <LogOut />}
                        <span>{isLoggingOut ? _("Logging out…") : _("Log out")}</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <AvailabilityEndTimeDialog availability={choosingEndFor} onClose={() => setChoosingEndFor(null)} />
        </>
    )
}

export default NavUserMenu

