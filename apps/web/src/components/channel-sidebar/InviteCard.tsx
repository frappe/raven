import { lazy, Suspense, useState } from "react"
import { UserPlus } from "lucide-react"
import { useLocalStorage } from "usehooks-ts"
import type { UserData } from "@db"
import { useIsMobile } from "@hooks/use-mobile"
import { useUserCookieData } from "@hooks/useUserCookieData"
import { useUsers } from "@hooks/useUsers"
import { hasRole } from "@lib/permissions"
import { siteKey } from "@lib/site"
import _ from "@lib/translate"
import { SidebarCard, SidebarCardAction } from "./SidebarCard"

// The dialog lives with the settings panels, which stay out of the main bundle.
const InviteUserDialog = lazy(() =>
    import("@components/features/settings/panels/Users/AddUserDialog").then((module) => ({ default: module.InviteUserDialog })),
)

/**
 * Whether `currentUser` has no one to message yet. Bots, disabled people and the Administrator
 * account that install adds are nobody's teammate. False until the list holds the user, so the
 * card doesn't show while people are still loading.
 */
const isAlone = (users: UserData[], currentUser: string): boolean => {
    const hasTeammate = users.some((user) => user.type !== "Bot" && user.enabled && user.name !== currentUser && user.name !== "Administrator")
    return !hasTeammate && users.some((user) => user.name === currentUser)
}

/**
 * Asks an admin who is alone in Raven to add their team, at the bottom of the channel sidebar.
 * Only for System Managers, since inviting creates the user, and only on desktop web.
 * Goes away once someone is added, or for good on this browser when dismissed.
 */
export const SidebarInviteCard = () => {
    const isMobile = useIsMobile()
    const { name: currentUser } = useUserCookieData()
    const users = useUsers()
    const [dismissed, setDismissed] = useLocalStorage(siteKey(`invite-card-dismissed:${currentUser}`), false)
    const [inviting, setInviting] = useState(false)
    const shown = !isMobile && !dismissed && hasRole("System Manager") && isAlone(users, currentUser)

    return (
        <>
            {shown && (
                <SidebarCard
                    theme="gray"
                    icon={UserPlus}
                    title={_("Invite your team")}
                    description={_("Add the people you work with to Raven.")}
                    onDismiss={() => setDismissed(true)}
                >
                    <SidebarCardAction theme="gray" onClick={() => setInviting(true)}>
                        {_("Add User")}
                    </SidebarCardAction>
                </SidebarCard>
            )}
            {/* Outside the card: adding someone takes the card away, and the dialog must outlive it. */}
            {inviting && (
                <Suspense fallback={null}>
                    <InviteUserDialog open onOpenChange={setInviting} />
                </Suspense>
            )}
        </>
    )
}
