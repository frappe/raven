import type { ComponentProps, ReactNode } from "react"
import { X, type LucideIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@components/ui/alert"
import { Button } from "@components/ui/button"
import { cn } from "@lib/utils"
import _ from "@lib/translate"

export type SidebarCardTheme = "gray" | "amber" | "red"

/** Raven's Button has no amber theme: the same subtle ramp Frappe UI's SidebarCard uses. */
const AMBER_ACTION = "bg-surface-amber-2 hover:bg-surface-amber-3 active:bg-surface-amber-4 text-ink-amber-7"

type SidebarCardProps = {
    theme: SidebarCardTheme
    icon: LucideIcon
    title: string
    description?: string
    /** Shows the dismiss button. */
    onDismiss?: () => void
    /** The card's action, a `SidebarCardAction`. */
    children: ReactNode
}

/** A notice for the channel sidebar: Frappe UI's SidebarCard, built on the alert. */
export const SidebarCard = ({ theme, icon: Icon, title, description, onDismiss, children }: SidebarCardProps) => (
    <Alert
        variant="outline"
        theme={theme}
        // A notice, not an announcement: no live region.
        role={undefined}
        // The icon is as tall as one line of the title, so it sits on the first line when the title wraps.
        className="rounded-6 border-outline-gray-1 bg-surface-base p-3 has-[>svg]:gap-x-1.5 [&>svg]:h-[1lh] [&>svg]:self-start [&>svg]:text-p-sm"
    >
        <Icon aria-hidden />
        <AlertTitle className={cn("text-p-sm-medium text-ink-gray-8", onDismiss && "pe-6")}>{title}</AlertTitle>
        {description && (
            <AlertDescription className="col-span-2 col-start-1 mt-1 text-p-xs text-ink-gray-6">{description}</AlertDescription>
        )}
        {children}
        {onDismiss && (
            <Button
                variant="ghost"
                size="xs"
                isIconButton
                aria-label={_("Dismiss")}
                onClick={onDismiss}
                className="absolute end-1.5 top-1.5"
            >
                <X />
            </Button>
        )}
    </Alert>
)

type SidebarCardActionProps = Omit<ComponentProps<typeof Button>, "theme" | "variant" | "size" | "className"> & {
    /** The card's theme; the button follows it. */
    theme: SidebarCardTheme
}

/** The card's full-width action button. */
export const SidebarCardAction = ({ theme, ...props }: SidebarCardActionProps) => (
    <Button
        variant="subtle"
        theme={theme === "red" ? "red" : "gray"}
        size="sm"
        className={cn("col-span-2 col-start-1 mt-3 w-full", theme === "amber" && AMBER_ACTION)}
        {...props}
    />
)
