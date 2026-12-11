import type { BillingTrial } from "@frappe/cloud-sdk/api"
import { CircleAlert, CircleX, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { formatDate } from "@lib/date"
import { useCloudSettings } from "@hooks/useCloudSettings"
import { useTrialCard } from "./useTrialCard"
import { SidebarCard, SidebarCardAction, type SidebarCardTheme } from "./SidebarCard"
import _ from "@lib/translate"

/** From this many days left, the card turns amber. */
const URGENT_DAYS = 3

const ICONS = { gray: CircleAlert, amber: TriangleAlert, red: CircleX } as const

type TrialCardContent = {
    theme: SidebarCardTheme
    title: string
    description: string
    action: string
    dismissible: boolean
}

const endsInTitle = (daysLeft: number) => {
    if (daysLeft <= 0) return _("Your trial ends today")
    if (daysLeft === 1) return _("Your trial ends tomorrow")
    return _("Your trial ends in {0} days", [String(daysLeft)])
}

/** What the card says for each state of the trial. */
const trialCardContent = (trial: BillingTrial): TrialCardContent => {
    if (trial.state === "Ended") {
        return {
            theme: "red",
            title: _("Your trial has ended"),
            description: trial.deletes_on
                ? _("Your site will be deleted on {0}. Choose a plan to keep it.", [formatDate(trial.deletes_on, "D MMM")])
                : _("Choose a plan to keep using your site."),
            action: _("Choose a plan"),
            dismissible: false,
        }
    }
    if (trial.held) {
        return {
            theme: "amber",
            title: _("Your plan is over your spending limit"),
            description: _("Raise the limit or choose a smaller plan to end your trial."),
            action: _("Manage billing"),
            dismissible: true,
        }
    }
    return {
        theme: trial.days_left <= URGENT_DAYS ? "amber" : "gray",
        title: endsInTitle(trial.days_left),
        description: _("Choose a plan to keep your site after the trial."),
        action: _("Choose a plan"),
        dismissible: true,
    }
}

type TrialCardProps = {
    trial: BillingTrial
    onAction: () => void
    /** True while the billing dialog opens. */
    opening?: boolean
    onDismiss?: () => void
}

/** A trial notice for the bottom of the sidebar. */
export const TrialCard = ({ trial, onAction, opening, onDismiss }: TrialCardProps) => {
    const content = trialCardContent(trial)

    return (
        <SidebarCard
            theme={content.theme}
            icon={ICONS[content.theme]}
            title={content.title}
            description={content.description}
            onDismiss={content.dismissible ? onDismiss : undefined}
        >
            <SidebarCardAction theme={content.theme} loading={opening} onClick={onAction}>
                {content.action}
            </SidebarCardAction>
        </SidebarCard>
    )
}

/** The trial card at the bottom of the channel sidebar, when there is a trial to show. */
export const SidebarTrialCard = () => {
    const { trial, dismiss } = useTrialCard()
    const { opening, open } = useCloudSettings()
    if (!trial) return null

    const openBilling = () =>
        open().catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : _("Could not open Cloud Settings")),
        )

    return <TrialCard trial={trial} opening={opening} onAction={openBilling} onDismiss={dismiss} />
}
