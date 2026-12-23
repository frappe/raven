import { useContext, useEffect, useState } from "react"
import { FrappeContext, type FrappeConfig } from "frappe-react-sdk"
import { toast } from "sonner"
import _ from "@lib/translate"
import { sessionUser } from "@lib/sessionUser"
import { randomUUID } from "@lib/uuid"
import { escapeHtml } from "@utils/htmlUtils"
import { useCreateDM } from "@hooks/useCreateDM"
import { enqueueSend } from "@stores/messages/messageSender"
import { Button } from "@components/ui/button"
import { DialogFooter } from "@components/ui/dialog"
import { Textarea } from "@components/ui/textarea"
import { errorResponseToast } from "@components/ui/error-banner"
import { ResponsiveDialog, ResponsiveDialogHeader } from "@components/features/message/actions/dialogs/ResponsiveDialog"
import { firstName } from "./format"
import type { RecapPerson } from "./types"

type MessagePersonDialogProps = {
    open: boolean
    /** Who the message goes to. */
    person: RecapPerson | null
    /** The line the message starts with. The viewer can change it. */
    text: string
    /** The picture that goes with the message. */
    picture: Promise<Blob> | null
    onClose: () => void
}

/** A message to one person from the recap: a picture of the slide and a line the viewer can change. It is sent from here. */
export function MessagePersonDialog({ open, person, text, picture, onClose }: MessagePersonDialogProps) {
    return (
        <ResponsiveDialog open={open} onClose={onClose}>
            {person && picture && <MessageForm key={person.user} person={person} text={text} picture={picture} onClose={onClose} />}
        </ResponsiveDialog>
    )
}

type MessageFormProps = { person: RecapPerson; text: string; picture: Promise<Blob>; onClose: () => void }

function MessageForm({ person, text, picture, onClose }: MessageFormProps) {
    const [draft, setDraft] = useState(text)
    const [sending, setSending] = useState(false)
    const preview = useObjectUrl(picture)
    const sendPicture = useSendPicture()
    const name = firstName(person)
    const send = async () => {
        setSending(true)
        const sent = await sendPicture(person.user, draft, picture)
        setSending(false)
        if (!sent) return
        toast.success(_("Sent to {0}", [name]))
        onClose()
    }
    return (
        <>
            <ResponsiveDialogHeader title={_("Send to {0}", [name])} description={_("{0} gets this picture and your message.", [name])} />
            <div className="flex max-h-[38dvh] min-h-40 items-center justify-center overflow-hidden rounded-lg bg-surface-gray-2">
                {preview && <img src={preview} alt={_("Your work besties this year")} className="max-h-[38dvh] w-auto" />}
            </div>
            <Textarea value={draft} aria-label={_("Message")} rows={3} onChange={(event) => setDraft(event.target.value)} />
            <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" size="md" onClick={onClose} disabled={sending}>{_("Cancel")}</Button>
                <Button variant="solid" size="md" className="max-sm:order-first" onClick={send} disabled={!preview} loading={sending} loadingText={_("Sending")}>
                    {_("Send")}
                </Button>
            </DialogFooter>
        </>
    )
}

/** An address for the picture once it is drawn, released when the form goes away. */
function useObjectUrl(picture: Promise<Blob>): string | undefined {
    const [url, setUrl] = useState<string>()
    useEffect(() => {
        let made: string | undefined
        let gone = false
        picture.then((blob) => {
            if (gone) return
            made = URL.createObjectURL(blob)
            setUrl(made)
        }).catch(() => toast.error(_("Couldn't draw the picture. Try again.")))
        return () => {
            gone = true
            if (made) URL.revokeObjectURL(made)
        }
    }, [picture])
    return url
}

/** Sends a picture and a line of text to a person's direct message. Answers false when it could not. */
function useSendPicture() {
    const { call, file: fileApi } = useContext(FrappeContext) as FrappeConfig
    const { createDM } = useCreateDM()
    return async (user: string, text: string, picture: Promise<Blob>): Promise<boolean> => {
        // A failure to open the direct message shows its own error.
        const channelID = await createDM(user, { navigate: false })
        if (!channelID) return false
        try {
            const blob = await picture
            const { width, height } = await createImageBitmap(blob)
            const file = new File([blob], "raven-recap.png", { type: blob.type })
            const uploaded = (await fileApi.uploadFile(file, { doctype: "Raven Message", isPrivate: true })).data.message
            const content = text.trim() ? `<p>${escapeHtml(text.trim())}</p>` : ""
            enqueueSend(call, { channelID, batchId: randomUUID(), owner: sessionUser().name, content, files: [{ file_url: uploaded.file_url, file_size: blob.size, width, height }] })
            return true
        } catch (error) {
            errorResponseToast(_("Could not send your message"), error as never)
            return false
        }
    }
}
