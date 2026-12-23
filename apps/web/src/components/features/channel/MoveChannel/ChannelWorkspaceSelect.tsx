import { useState } from "react"
import { WorkspaceSelect } from "@components/common/WorkspaceSelect"
import { PrefRow } from "@components/features/profile/PrefRows"
import { useWorkspaces, type WorkspaceFields } from "@hooks/useWorkspaces"
import _ from "@lib/translate"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"
import { MoveChannelDialog } from "./MoveChannelDialog"

type Props = {
    channel: ChannelListItem
    /** Workspaces the channel can move to. Render this row only when there are some. */
    targets: WorkspaceFields[]
}

/**
 * "Workspace" as a value row: it shows where the channel lives, and picking another
 * workspace asks for confirmation. The select stays on the current workspace until the move succeeds.
 */
export const ChannelWorkspaceSelect = ({ channel, targets }: Props) => {
    const [target, setTarget] = useState<WorkspaceFields | null>(null)
    const { workspaces } = useWorkspaces()
    const current = workspaces.find((workspace) => workspace.name === channel.workspace)

    if (!current) return null

    return (
        <>
            <PrefRow
                label={_("Workspace")}
                description={_("Where this channel lives")}
                control={
                    <WorkspaceSelect
                        value={current.name}
                        onValueChange={(next) => setTarget(targets.find((workspace) => workspace.name === next) ?? null)}
                        workspaces={[current, ...targets]}
                        inputSize="md"
                        ariaLabel={_("Workspace")}
                        className="w-auto max-w-44"
                    />
                }
            />
            <MoveChannelDialog channel={channel} target={target} onClose={() => setTarget(null)} />
        </>
    )
}
