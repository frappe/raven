import { useState } from "react"
import { NavLink, Navigate } from "react-router"
import { toast } from "sonner"
import { ArrowLeftRight, Bookmark, Bell, CalendarClock, LogOut, Sun, Moon, SunMoon, ChevronDown, Edit, SlidersHorizontal, ChevronRight } from "lucide-react"
import { siteUrl } from "@lib/site"
import useCurrentRavenUser from "@raven/lib/hooks/useCurrentRavenUser"
import { useTheme } from "@components/theme-provider"
import { useLogout } from "@hooks/useLogout"
import { useIsMobile } from "@hooks/use-mobile"
import { useIsPushNotificationEnabled } from "@hooks/fetchers/useIsPushNotificationEnabled"
import { ProfileRow } from "@components/features/profile/ProfileRow"
import { useUnreadReminderCount } from "@components/features/reminders/useReminders"
import { EditProfileDrawer } from "@components/features/profile/EditProfileDrawer"
import { PreferencesDrawer } from "@components/features/profile/PreferencesDrawer"
import { useScheduledMessagesCount } from "@components/features/schedule-send/useScheduledMessages"
import { ProfileImageMenu } from "@components/features/profile/ProfileImageMenu"
import { RecapProfileRow } from "@components/features/recap/RecapBanner"
import { PageHeader } from "@components/layout/PageHeader"
import AppMobileFooter from "@components/features/header/AppMobileFooter"
import { getStatusIndicatorColor } from "@components/features/message/UserAvatar"
import { StatusUntil } from "@components/common/StatusUntil"
import { useEffectiveStatus } from "@hooks/useEffectiveStatus"
import { cn } from "@lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@components/ui/dropdown-menu"
import { Switch } from "@components/ui/switch"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@components/ui/alert-dialog"
import { Button } from "@components/ui/button"
import { getErrorMessage } from "@lib/frappe"
import { enablePush, disablePush, isPushEnabled } from "@lib/push"
import { FrappeError } from "frappe-react-sdk"
import _ from "@lib/translate"
import { Separator } from "@components/ui/separator"
import { Badge } from "@components/ui/badge"

const Profile = () => {
    const { myProfile } = useCurrentRavenUser()
    const status = useEffectiveStatus(myProfile)
    const { theme, setTheme } = useTheme()
    const { logout, isLoggingOut } = useLogout()
    const isMobile = useIsMobile()
    const isPushAvailable = useIsPushNotificationEnabled()
    const unreadReminders = useUnreadReminderCount()
    const [editOpen, setEditOpen] = useState(false)
    const [prefsOpen, setPrefsOpen] = useState(false)
    const scheduledCount = useScheduledMessagesCount()
    const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false)

    // Source of truth for "enabled on this device" is the stored FCM token (lib/push).
    const [pushOn, setPushOn] = useState<boolean>(() => isPushEnabled())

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

    // Mobile/PWA-only page — desktop has the settings dialog instead. Redirect home if
    // somehow reached on desktop (e.g. direct URL). Checked after hooks to keep hook order.
    if (!isMobile) return <Navigate to="/" replace />

    return (
        <div className="flex h-dvh flex-col overflow-hidden">
            <PageHeader title={_("Profile")} />

            <div className="flex-1 overflow-y-auto p-2 space-y-4">
                {/* Identity card */}
                <div className="gap-1">
                    {myProfile && (
                        <div className="flex flex-col w-full items-center gap-4 px-4 py-4 text-start">
                            {/* Tapping the avatar opens the Upload / Remove photo menu */}
                            <ProfileImageMenu />
                            <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
                                <span className="truncate text-4xl-semibold text-center text-ink-gray-9">{myProfile.full_name}</span>
                                {/* Invisible hides your status from others, not from you, so its end time shows here. */}
                                {status?.availability && (
                                    <span className="flex items-center justify-center gap-1.5 text-base md:text-sm text-ink-gray-5">
                                        <span className={cn("size-2 shrink-0 rounded-full", getStatusIndicatorColor(status.availability))} />
                                        <span className="truncate">{status.availability}</span>
                                        {status.availabilityEndsAt && (
                                            <>
                                                <span aria-hidden="true" className="text-ink-gray-4">·</span>
                                                <StatusUntil endsAt={status.availabilityEndsAt} className="shrink-0" />
                                            </>
                                        )}
                                    </span>
                                )}
                                {status?.customStatus && (
                                    <div className="flex flex-col items-center gap-0.5">
                                        <p className="text-center text-lg md:text-sm text-ink-gray-6 break-words line-clamp-2">{status.customStatus}</p>
                                        <StatusUntil endsAt={status.customStatusEndsAt} className="text-base md:text-sm text-ink-gray-5" />
                                    </div>
                                )}
                            </div>

                        </div>
                    )}

                </div>
                <RecapProfileRow />
                <div className="flex flex-col px-1 gap-0 divide-y divide-outline-gray-1">
                    {/* Appearance — whole row opens the theme menu; icon + label reflect the choice */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <ProfileRow
                                icon={theme === "dark" ? Moon : theme === "system" ? SunMoon : Sun}
                                label={_("Appearance")}
                                className="rounded-t-lg"
                                trailing={
                                    <span className="flex items-center gap-1 text-base text-ink-gray-7">
                                        {theme === "dark" ? _("Dark") : theme === "system" ? _("System") : _("Light")}
                                        <ChevronDown className="size-4" />
                                    </span>
                                }
                            />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem onClick={() => setTheme("light")}><Sun />{_("Light")}</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setTheme("dark")}><Moon />{_("Dark")}</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setTheme("system")}><SunMoon />{_("System")}</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>


                    {/* Push notifications — only when the server can deliver them. asLabel
                        makes a tap anywhere on the row toggle the switch. */}
                    {isPushAvailable && (
                        <ProfileRow
                            icon={Bell}
                            label={_("Push notifications")}
                            asLabel
                            trailing={<Switch size="md" checked={pushOn} onCheckedChange={togglePush} />}
                        />
                    )}

                    {/* Composer, sidebar + quick-emoji preferences (desktop keeps these
                        in the settings dialog's Preferences panel) */}
                    <ProfileRow icon={SlidersHorizontal} label={_("Preferences")} onClick={() => setPrefsOpen(true)} trailing={<ChevronRight className="size-4" />} />

                    {/* Later: reminders + saved messages. Unread pill mirrors the
                        desktop sidebar badge (schedule-send's mobile pattern). */}
                    <NavLink to="/later">
                        <ProfileRow
                            icon={Bookmark}
                            label={_("Later")}
                            trailing={
                                <span className="flex items-center gap-2">
                                    {unreadReminders > 0 && (
                                        <span className="h-4 min-w-4 px-1 flex items-center justify-center rounded-full bg-surface-red-6 text-ink-base dark:text-ink-red-1 text-[10px] leading-none">
                                            {unreadReminders > 9 ? "9+" : unreadReminders}
                                        </span>
                                    )}
                                    <ChevronRight className="size-4" />
                                </span>
                            }
                        />
                    </NavLink>

                    {/* Scheduled messages — hidden when none, like the desktop icon */}
                    {scheduledCount > 0 && (
                        <NavLink to="/scheduled-messages">
                            <ProfileRow
                                icon={CalendarClock}
                                label={_("Scheduled messages")}
                                trailing={
                                    <span className="flex items-center gap-2">
                                        <Badge>
                                            {scheduledCount}
                                        </Badge>
                                        <ChevronRight className="size-4" />
                                    </span>
                                }
                            />
                        </NavLink>
                    )}

                    <ProfileRow icon={Edit} label={_("Edit profile")} onClick={() => setEditOpen(true)} className="rounded-b-lg" />

                    {/* <Separator className="my-2" /> */}


                </div>
                <div className="px-1">
                    {/* Native: back to the site picker with the session kept. */}
                    {import.meta.env.VITE_NATIVE && (
                        <ProfileRow icon={ArrowLeftRight} label={_("Switch site")} onClick={() => import("../../native/session").then((m) => m.switchSite())} className="mt-4 rounded-lg" />
                    )}
                    {/* Log out */}
                    <ProfileRow icon={LogOut} label={_("Log out")} destructive onClick={() => setConfirmLogoutOpen(true)} className="mt-4 rounded-lg" />
                </div>

                <div className="px-4 pt-10 pb-16 text-center w-full flex items-center justify-center flex-col gap-2">
                    <span className="text-base text-ink-gray-4">Raven <span className="font-numeric">v{window?.frappe?.boot.versions.raven}</span></span>
                    <img src={siteUrl("/assets/frappe/images/frappe-comp-logo.svg")} alt="Frappe" className="h-5 w-auto dark:invert" />
                </div>
            </div>

            <EditProfileDrawer open={editOpen} onOpenChange={setEditOpen} />
            <PreferencesDrawer open={prefsOpen} onOpenChange={setPrefsOpen} />

            <AlertDialog open={confirmLogoutOpen} onOpenChange={setConfirmLogoutOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-semibold">
                            {_("Log out of your account?")}
                        </AlertDialogTitle>
                        <AlertDialogDescription className="sr-only">
                            {_("Are you sure you want to log out of your account?")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isLoggingOut}>{_("Cancel")}</AlertDialogCancel>
                        {/* Plain Button (not AlertDialogAction) so the dialog stays open with a
                            spinner while logging out; on failure the toast shows and it remains. */}
                        <Button type="button" variant="solid" theme="red" size="md" loading={isLoggingOut} loadingText={_("Logging out…")} onClick={logout}>
                            {_("Log out")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <AppMobileFooter />
        </div>
    )
}

export default Profile
