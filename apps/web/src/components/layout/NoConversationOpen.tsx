import type { ReactNode } from "react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@components/ui/empty"
import { Island } from "@components/layout/Island"

/**
 * Shown where the chat would be when no channel or direct message is open.
 * It has the frame of a chat page: the canvas gutter, then an island.
 */
export const NoConversationOpen = ({ icon, title, description }: { icon: ReactNode; title: string; description: string }) => (
    <div className="flex min-h-0 min-w-0 flex-1 p-0 md:p-1">
        <Island className="flex-1 items-center justify-center">
            <Empty>
                <EmptyMedia>{icon}</EmptyMedia>
                <EmptyHeader>
                    <EmptyTitle>{title}</EmptyTitle>
                    <EmptyDescription>{description}</EmptyDescription>
                </EmptyHeader>
            </Empty>
        </Island>
    </div>
)
