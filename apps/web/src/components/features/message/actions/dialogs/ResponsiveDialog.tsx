import { useRef, type ReactNode } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@components/ui/dialog"
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@components/ui/drawer"
import { useIsMobile } from "@hooks/use-mobile"
import { useNoDragWhileScrolled } from "@hooks/useNoDragWhileScrolled"

/**
 * A centred Dialog on desktop and a bottom sheet on mobile, for the message-action,
 * reminder and status end-time dialogs. Pair with ResponsiveDialogHeader for the title.
 */
export const ResponsiveDialog = ({
    open,
    onClose,
    children,
}: {
    open: boolean
    onClose: () => void
    children: ReactNode
}) => {
    const isMobile = useIsMobile()
    const noDragProps = useNoDragWhileScrolled()
    const returnFocusTo = useRef<HTMLElement | null>(null)

    if (isMobile) {
        return (
            <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
                <DrawerContent>
                    {/* Positional no-drag (see useNoDragWhileScrolled): whichever scroller
                        moves — this wrapper, or a nested list like the attach checklist —
                        stamps itself, so scrolled content scrolls and a pull from the top
                        dismisses. The height cap keeps a long field list scrolling inside
                        the sheet instead of pushing it past the top of the screen. */}
                    <div {...noDragProps} className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto px-4 pb-8 pt-2">
                        {children}
                    </div>
                </DrawerContent>
            </Drawer>
        )
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent
                // Radix returns focus to a DialogTrigger, which these dialogs don't have; without
                // this it lands on <body>. Focus goes back to what had it when the dialog opened.
                onOpenAutoFocus={() => {
                    returnFocusTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
                }}
                onCloseAutoFocus={(event) => {
                    if (!returnFocusTo.current?.isConnected) return
                    event.preventDefault()
                    returnFocusTo.current.focus({ preventScroll: true })
                }}
            >
                {children}
            </DialogContent>
        </Dialog>
    )
}

/**
 * The matching header: DrawerTitle/DrawerDescription in the sheet (left-aligned,
 * per the other mobile sheets), DialogHeader in the dialog. The description is
 * ALWAYS rendered — screen readers need one on both primitives — and
 * `hideDescription` only demotes it to sr-only for sighted users.
 */
export const ResponsiveDialogHeader = ({
    title,
    description,
    hideDescription = false,
}: {
    title: ReactNode
    description: ReactNode
    hideDescription?: boolean
}) => {
    const isMobile = useIsMobile()

    if (isMobile) {
        return (
            <div className="flex flex-col gap-1">
                <DrawerTitle className="text-start">{title}</DrawerTitle>
                <DrawerDescription className={hideDescription ? "sr-only" : undefined}>{description}</DrawerDescription>
            </div>
        )
    }

    return (
        <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={hideDescription ? "sr-only" : undefined}>{description}</DialogDescription>
        </DialogHeader>
    )
}
