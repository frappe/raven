import { useId, useState } from "react"
import { ChannelIcon } from "@components/common/ChannelIcon/ChannelIcon"
import { Button } from "@components/ui/button"
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@components/ui/alert-dialog"
import ErrorBanner from "@components/ui/error-banner"
import { Label } from "@components/ui/label"
import { RadioGroup, RadioGroupItem } from "@components/ui/radio-group"
import { useChannelMembers } from "@hooks/useChannelMembers"
import { useUsersById } from "@hooks/useMessageRowLookups"
import { useWorkspaces, type WorkspaceFields } from "@hooks/useWorkspaces"
import _, { withElements } from "@lib/translate"
import { useFetchWorkspaceMembers } from "@raven/lib/hooks/useFetchWorkspaceMembers"
import type { ChannelListItem } from "@raven/types/common/ChannelListItem"
import { missingMembers } from "./moveChannel"
import { useMoveChannel } from "./useMoveChannel"

type Props = {
    channel: ChannelListItem
    /** The workspace to move to. The dialog is open while this is set. */
    target: WorkspaceFields | null
    onClose: () => void
}

/** Confirms moving a channel to another workspace. Its content mounts only while open, so a closed dialog fetches nothing. */
export const MoveChannelDialog = ({ channel, target, onClose }: Props) => {
    // The content keeps its target while the dialog animates out.
    const [shown, setShown] = useState(target)
    if (target && target !== shown) setShown(target)

    return (
        <AlertDialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
            <AlertDialogContent className="sm:max-w-xl">
                {shown && <MoveChannelBody channel={channel} target={shown} onClose={onClose} />}
            </AlertDialogContent>
        </AlertDialog>
    )
}

type MissingChoice = "add" | "remove"

const MoveChannelBody = ({ channel, target, onClose }: Props & { target: WorkspaceFields }) => {
    const [choice, setChoice] = useState<MissingChoice>("add")
    const { moveChannel, loading, error } = useMoveChannel()
    const { missing, failed, retry } = useMissingMembers(channel.name, target.name)
    const source = useWorkspaces().workspaces.find((workspace) => workspace.name === channel.workspace)

    const onConfirm = () => {
        // A failed move keeps the dialog open; the banner shows why.
        moveChannel(channel, target, choice === "add").then(onClose).catch(() => {})
    }

    return (
        <>
            <AlertDialogHeader>
                <AlertDialogTitle>{_("Move channel to {0} workspace?", [target.workspace_name])}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                    <div className="space-y-4 pt-1">
                        {error ? <ErrorBanner error={error} /> : null}
                        <p>
                            {withElements(_("Please understand that when you move {0} to {1} workspace:"), [
                                // inline-block: the icon never wraps away from the name.
                                <strong key="channel" className="inline-block">
                                    <ChannelIcon type={channel.type} aria-hidden className="me-0.5 inline size-[1em] align-[-0.125em]" />
                                    {channel.channel_name}
                                </strong>,
                                <strong key="workspace">{target.workspace_name}</strong>,
                            ])}
                        </p>
                        <ul className="list-inside list-disc space-y-1">
                            <li>{_("Its messages, files, threads and pins will move with it")}</li>
                            {source && <li>{_("It will be removed from {0} workspace", [source.workspace_name])}</li>}
                        </ul>
                        {failed && (
                            <p role="alert" className="flex flex-wrap items-center gap-2 text-ink-red-8">
                                {_("Could not check which channel members are in {0} workspace.", [target.workspace_name])}
                                <Button type="button" variant="outline" size="sm" onClick={retry}>{_("Try again")}</Button>
                            </p>
                        )}
                        {missing && missing.length > 0 && (
                            <MissingMembersChoice ids={missing} targetName={target.workspace_name} choice={choice} onChoice={setChoice} />
                        )}
                    </div>
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel disabled={loading}>{_("Cancel")}</AlertDialogCancel>
                <Button
                    type="button"
                    size="md"
                    onClick={onConfirm}
                    loading={loading}
                    loadingText={_("Moving...")}
                    disabled={missing === null}
                >
                    {_("Move")}
                </Button>
            </AlertDialogFooter>
        </>
    )
}

/** Channel members who are not in the target workspace. `missing` is null until both lists load. */
const useMissingMembers = (channelID: string, targetWorkspaceID: string) => {
    const channelMembers = useChannelMembers(channelID)
    const workspaceMembers = useFetchWorkspaceMembers(targetWorkspaceID)

    const channelMemberIDs = channelMembers.isLoading || channelMembers.error ? undefined : channelMembers.memberIds
    const workspaceMemberIDs = workspaceMembers.data?.message.map((member) => member.user)

    return {
        missing: missingMembers(channelMemberIDs, workspaceMemberIDs),
        failed: channelMembers.error || Boolean(workspaceMembers.error),
        retry: () => {
            channelMembers.mutate()
            workspaceMembers.mutate()
        },
    }
}

type ChoiceProps = {
    ids: string[]
    targetName: string
    choice: MissingChoice
    onChoice: (choice: MissingChoice) => void
}

const MissingMembersChoice = ({ ids, targetName, choice, onChoice }: ChoiceProps) => {
    const usersById = useUsersById()
    const names = ids.map((id) => usersById.get(id)?.full_name || id)
    const questionID = useId()

    return (
        <div className="space-y-3">
            <p id={questionID} className="text-ink-gray-8">{missingSentence(names, targetName)}</p>
            <RadioGroup
                aria-labelledby={questionID}
                value={choice}
                onValueChange={(value) => onChoice(value as MissingChoice)}
                className="gap-2.5"
            >
                <div className="flex items-center gap-2">
                    <RadioGroupItem value="add" id={`${questionID}-add`} />
                    <Label htmlFor={`${questionID}-add`} className="cursor-pointer text-base">
                        {_("Add them to {0} workspace", [targetName])}
                    </Label>
                </div>
                <div className="flex items-center gap-2">
                    <RadioGroupItem value="remove" id={`${questionID}-remove`} />
                    <Label htmlFor={`${questionID}-remove`} className="cursor-pointer text-base">
                        {_("Remove them from this channel")}
                    </Label>
                </div>
            </RadioGroup>
        </div>
    )
}

/** Names up to four people. Beyond that, three names and a count, so the count is never one. */
const missingSentence = (names: string[], targetName: string): string => {
    if (names.length === 1) return _("{0} is not a member of {1} workspace.", [names[0], targetName])
    if (names.length <= 4) {
        return _("{0} and {1} are not members of {2} workspace.", [names.slice(0, -1).join(", "), names[names.length - 1], targetName])
    }
    return _("{0} and {1} others are not members of {2} workspace.", [names.slice(0, 3).join(", "), String(names.length - 3), targetName])
}
