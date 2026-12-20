import { forwardRef, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { EditorContent, useEditorState } from "@tiptap/react"
import { FrappeConfig, FrappeContext, useSWRConfig } from "frappe-react-sdk"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { selectAtom } from "jotai/utils"
import { useDebounceCallback } from "usehooks-ts"
import { toast } from "sonner"
import { Type, Lock } from "lucide-react"
import { InputFileList, AddFileButton } from "./InputFiles"
import SendButton from "./SendButton"
import { MentionButton } from "./MentionButton"
import { EmojiPickerButton } from "./EmojiPickerButton"
import { CreatePollDialog } from "./CreatePollDialog"
import { uploadedFilesAtom, uploadingFilesAtom, pendingSendAtom, preparingFilesAtom, useAttachFile, type UploadedFile } from "./useFileInput"
import { registerComposerFocus } from "./composerFocus"
import { consumeSharedFiles } from "./sharedFiles"
import { useRavenEditor, EDITOR_MIN_H } from "@components/features/editor/useRavenEditor"
import { useQuietSendMode } from "@hooks/useQuietHours"
import { linkifyBeforeSend } from "@components/features/editor/linkifyOnSend"
import { EditorFormattingToolbar } from "@components/features/editor/EditorFormattingToolbar"
import { ScheduleSendDialog } from "@components/features/schedule-send/ScheduleSendDialog"
import { ScheduledMessagesBanner } from "@components/features/schedule-send/ScheduledMessagesBanner"
import { SCHEDULED_MESSAGES_KEY } from "@components/features/schedule-send/ScheduledMessagesList"
import type { SchedulePick } from "@lib/timeUtils"
import { ReplyPreviewBanner, toReplyDetails } from "./ReplyPreviewBanner"
import { replyContext } from "./replyContext"
import { GifPickerButton } from "./gifs/GifPickerButton"
import { StagedGifBanner } from "./gifs/StagedGifBanner"
import { MentionWarningBanner } from "./MentionWarningBanner"
import { QuietHoursBanner } from "./QuietHoursBanner"
import { MobileComposerActions } from "./MobileComposerActions"
import { VoiceNoteButton } from "./VoiceNoteButton"
import { VoiceComposer } from "./VoiceComposer"
import { useVoiceRecording } from "./useVoiceRecording"
import { useLocationShare } from "./location/useLocationShare"
import { PickerBoundary } from "./location/PickerBoundary"
import { ShareLocationButton } from "./location/ShareLocationButton"
import { useContactShare } from "./contact/useContactShare"
import { ShareContactButton } from "./contact/ShareContactButton"
import { canShareLocation } from "@lib/locationSupport"
import { canShareContact } from "@lib/contactSupport"
import { siteHasFeature } from "../../../native/platform"
import { normalizePicked, type PickedContact } from "../../../native/contacts"
import { isVCardFile, parseVCards } from "@lib/vcard"
import { canRecordVoice } from "./recordingFormat"
import { loadDraft, saveDraft } from "./draft"
import { useTypingEmitter } from "@stores/typing/useTypingEmitter"
import { TypingIndicator } from "./TypingIndicator"
import { useIsMobile } from "@hooks/use-mobile"
import { useIsKeyboardOpen } from "@hooks/useIsKeyboardOpen"
import { enqueueSend } from "@stores/messages/messageSender"
import { buildGifHtml, getKlipyConfig, registerShare, type KlipyGif } from "@lib/klipy"
import { editingMessageAtom, linkedDocumentAtom, replyToMessageAtom, stagedGifAtom, type StagedGif } from "@utils/channelAtoms"
import { getLastEditableMessage } from "@components/features/message/actions/editTarget"
import { useChannelById } from "@stores/channels/useChannelList"
import { isInReadOnlyMode } from "@lib/frappe"
import { useUserCookieData } from "@hooks/useUserCookieData"
import _ from "@lib/translate"
import { Button } from "@components/ui/button"
import { errorResponseToast } from "@components/ui/error-banner"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@components/ui/tooltip"
import { cn } from "@lib/utils"
import { randomUUID } from "@lib/uuid"
import { Separator } from "@components/ui/separator"
import AttachFrappeDocumentDialog, { LinkedDocumentBanner } from "./AttachFrappeDocumentDialog"

// The map and its dialog stay out of the composer's initial chunk until first open.
const LocationPicker = lazy(() => import("./location/LocationPicker").then((m) => ({ default: m.LocationPicker })))

/** The picked GIF as message HTML, or "" when there is none. */
const toGifHtml = (staged: StagedGif | null) => (staged && buildGifHtml(staged.gif)) || ""

/** Uploaded files in the shape the send and schedule endpoints take. */
const toOutgoingFiles = (files: UploadedFile[]) =>
    files.map((f) => ({ file_url: f.fileURL, file_size: f.size, width: f.width, height: f.height }))

interface ChatInputProps {
    channelID: string
    /**
     * Override DM detection (controls the mention warning banner). A thread composer
     * passes its PARENT's DM status, since the thread channel itself isn't in the
     * channel store and would otherwise read as a non-DM.
     */
    isDirectMessage?: boolean,
    /** Send in the parentChannelID of the thread if it is a thread */
    parentChannelID?: string | null,
    /** Mounted but hidden under another layer (the mobile thread): a recording there is discarded. */
    covered?: boolean,
}

/**
 * The message composer.
 *
 * On send, we show the message on screen right away (attachments first, then text,
 * all sharing one client_id so they group together), clear the input, then send to
 * the server. The server's response is the source of truth: it replaces the
 * shown-immediately message with the real one. A failure marks it failed with inline
 * Retry / Discard.
 *
 * Hold-for-uploads: if the user sends while files are still uploading, we don't drop
 * them — we mark the send as waiting and send it automatically once every upload
 * finishes (pendingSendAtom). The actual send (dispatchSend) is split out so the
 * normal path and the waiting path share one implementation.
 */
// Inert composer parts while recording: they read as disabled.
const RECORDING_DISABLED = "[&_*]:text-ink-gray-4 [&_button]:bg-transparent!"

// A share sends one message per contact, so a whole exported address book must not flood the channel.
const MAX_SHARED_CONTACTS = 10
const MAX_VCARD_BYTES = 10 * 1024 * 1024

/** Each shared .vcf's usable contacts in file order, with counts of what was dropped and why. */
const readSharedContacts = async (files: File[]) => {
    const contacts: PickedContact[] = []
    let empty = 0
    let unreadable = 0
    for (const file of files) {
        const text = file.size > MAX_VCARD_BYTES ? "" : await file.text().catch(() => "")
        const cards = parseVCards(text)
        if (!cards.length) unreadable++
        for (const card of cards) {
            const contact = normalizePicked(card)
            if (contact) contacts.push(contact)
            else empty++
        }
    }
    return { contacts, empty, unreadable }
}

const ChatInput = forwardRef<HTMLFormElement, ChatInputProps>(({ channelID, isDirectMessage, parentChannelID, covered = false }, ref) => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    const [files, setFiles] = useAtom(uploadedFilesAtom(channelID))
    const [pendingSend, setPendingSend] = useAtom(pendingSendAtom(channelID))
    const [replyTo, setReplyTo] = useAtom(replyToMessageAtom(channelID))
    const [linkedDocument, setLinkedDocument] = useAtom(linkedDocumentAtom(channelID))
    const [stagedGif, setStagedGif] = useAtom(stagedGifAtom(channelID))
    const { name: currentUser } = useUserCookieData()
    const isMobile = useIsMobile()
    // The mention warning banner (on-leave / non-member) is channel-only — DMs and DM
    // threads have no membership to manage and you're talking to one person already.
    // A thread composer passes isDirectMessage (its parent's status) since the thread
    // channel isn't in the store; otherwise self-detect from the channel.
    const channelIsDM = useChannelById(channelID)?.is_direct_message === 1
    const isDM = isDirectMessage ?? channelIsDM

    // Restore any saved draft once on mount. ChatInput is keyed by channel, so this
    // reads the right channel's draft on every channel switch.
    const [initialDraft] = useState(() => loadDraft(channelID))

    // Formatting toolbar visibility — off by default (clean composer), toggled by
    // the Type button in the action bar.
    const [showFormatting, setShowFormatting] = useState(false)
    // Bumped by the ⌘⇧U shortcut to open the link popover (also reveals the toolbar).
    const [linkSignal, setLinkSignal] = useState(0)

    // The editor's keydown/paste closures (built once) call the latest handlers via these refs.
    const sendRef = useRef<(opts?: { sendSilently?: boolean }) => void>(() => { })
    const linkRef = useRef<() => void>(() => { })
    linkRef.current = () => {
        setShowFormatting(true)
        setLinkSignal((n) => n + 1)
    }
    const onAddFile = useAttachFile(channelID)
    const filesRef = useRef<(files: File[]) => void>(() => { })
    filesRef.current = onAddFile
    // Escape, or a fresh Backspace press when empty, cancels the active reply (reads the latest replyTo).
    const cancelReplyRef = useRef<() => boolean>(() => false)
    cancelReplyRef.current = () => {
        if (!replyTo) return false
        setReplyTo(null)
        return true
    }

    // A fresh Backspace press in the empty composer removes the picked GIF.
    const removeStagedGifRef = useRef<() => boolean>(() => false)
    removeStagedGifRef.current = () => {
        if (!stagedGif) return false
        setStagedGif(null)
        return true
    }

    // Up-arrow on the empty composer edits your last message — when it's editable.
    const setEditing = useSetAtom(editingMessageAtom(channelID))
    const editLastRef = useRef<() => boolean>(() => false)
    editLastRef.current = () => {
        const target = getLastEditableMessage(channelID, currentUser)
        if (!target) return false
        setEditing(target.name)
        return true
    }

    // A held send waits on these: any file still uploading blocks dispatch; an
    // errored upload settles but must not be silently sent without. We subscribe
    // to just these booleans (not the array) so per-tick upload-progress updates
    // don't re-render this component — and with it the editor — on every percent.
    const isUploading = useAtomValue(
        useMemo(() => selectAtom(uploadingFilesAtom(channelID), (f) => f.some((file) => file.status === "uploading")), [channelID]),
    )
    // A pick still being handed over holds a send too, or the message would leave without it.
    const hasUploadsInFlight = useAtomValue(preparingFilesAtom(channelID)).length > 0 || isUploading
    const hasFailedUploads = useAtomValue(
        useMemo(() => selectAtom(uploadingFilesAtom(channelID), (f) => f.some((file) => file.status === "error")), [channelID]),
    )

    const editor = useRavenEditor({ submitRef: sendRef, linkRef, filesRef, cancelReplyRef, removeStagedRef: removeStagedGifRef, editLastRef, content: initialDraft || undefined, autofocus: true, placeholder: _("Type a message...") })

    // On mobile the composer bottom padding is keyboard-aware: closed → clear the home
    // indicator (safe-area inset, with an Android floor); open → just the row's own py-2,
    // since the composer sits above the keyboard and the inset would be dead space.
    // Desktop keeps its plain pb-3/pb-4. Scoped to this editor's focus.
    // Gated to mobile so desktop doesn't attach unused focus + visualViewport listeners.
    const keyboardOpen = useIsKeyboardOpen(editor, isMobile)

    // Reactive "is there anything worth sending" — text that isn't just whitespace, or a
    // non-text inline node (mention, emoji, etc.). `editor.isEmpty` treats "   " as content,
    // so we can't use it here. Drives both the send-button disabled state and the send guard.
    const editorHasContent = useEditorState({
        editor,
        selector: ({ editor: e }) => {
            // Fast O(1) reject for the blank composer (its resting state) — skip the doc walks.
            if (!e || e.isEmpty) return false
            if (e.state.doc.textContent.trim().length > 0) return true
            // Non-empty but no text: only "content" if there's a non-text inline node (mention/emoji).
            let hasInlineNonText = false
            e.state.doc.descendants((node) => {
                if (!node.isText && node.isInline) {
                    hasInlineNonText = true
                    return false
                }
                return true
            })
            return hasInlineNonText
        },
    })

    // Persist the draft as the user types (debounced). Stable callback so the
    // debounced instance — and its flush() on unmount — stay identity-stable.
    const persistDraft = useDebounceCallback(
        useCallback(() => {
            if (!editor) return
            saveDraft(channelID, editor.isEmpty ? "" : editor.getHTML())
        }, [editor, channelID]),
        500,
    )

    useEffect(() => {
        if (!editor) return
        editor.on("update", persistDraft)
        return () => {
            editor.off("update", persistDraft)
            // Switching channels unmounts this — write the latest text now so it isn't
            // lost in the debounce window.
            persistDraft.flush()
        }
    }, [editor, persistDraft])

    // Broadcast this user's typing state off editor updates. Ref-based — adds
    // ZERO re-renders per keystroke (see useTypingEmitter); a hard stop fires on
    // send and on unmount/channel switch (inside the hook). Emptying the input
    // (select-all delete, backspace to nothing) also reads as "stopped typing" —
    // there's no draft left that anyone is waiting on.
    const { onUserType, stopTyping } = useTypingEmitter(channelID)
    useEffect(() => {
        if (!editor) return
        const onUpdate = () => {
            if (editor.isEmpty) stopTyping()
            else onUserType()
        }
        editor.on("update", onUpdate)
        return () => {
            editor.off("update", onUpdate)
        }
    }, [editor, onUserType, stopTyping])

    /** Build the optimistic batch, clear the composer, and fire the request. */
    const dispatchSend = useCallback((opts?: { sendSilently?: boolean }) => {
        if (!editor) return
        const isEmpty = editor.isEmpty
        const gifHtml = toGifHtml(stagedGif)
        // A staged document or GIF is sendable on its own — like a files-only send.
        if (isEmpty && files.length === 0 && !linkedDocument && !gifHtml) return

        // Catch URLs the live linkifiers missed (mobile IME paste fires no
        // ClipboardEvent; autolink waits for a delimiter that send never types).
        if (!isEmpty) linkifyBeforeSend(editor)
        // The GIF goes below the text, in the same message.
        const content = (isEmpty ? "" : editor.getHTML()) + gifHtml
        const outgoingFiles = toOutgoingFiles(files)
        const batchId = randomUUID()

        // Shows the message on screen, saves it to the outbox, then sends it.
        enqueueSend(call, { channelID, batchId, owner: currentUser, content, files: outgoingFiles, ...replyContext(replyTo), sendSilently: opts?.sendSilently, linkedDocument: linkedDocument ?? undefined })

        // Clear the composer right away — the message is already on screen
        editor.commands.clearContent()
        setFiles([])
        if (replyTo) setReplyTo(null)
        if (linkedDocument) setLinkedDocument(null)
        if (stagedGif && gifHtml) registerShare(stagedGif.gif.slug, stagedGif.query)
        if (stagedGif) setStagedGif(null)
        // Drop the saved draft (and any pending debounced write of the old text).
        persistDraft.cancel()
        saveDraft(channelID, "")
        // The message is sent — stop broadcasting "typing" right away.
        stopTyping()
        // Desktop only: refocus so the next message can be typed immediately.
        // On mobile, sending must never CHANGE keyboard state: SendButton keeps
        // the keyboard open by not stealing focus (mousedown preventDefault),
        // and a file-only send with the keyboard closed — including a held send
        // dispatched later by the uploads-settled effect — must not pop it.
        if (!isMobile) editor.commands.focus()
    }, [editor, files, channelID, currentUser, call, setFiles, replyTo, setReplyTo, linkedDocument, setLinkedDocument, stagedGif, setStagedGif, persistDraft, stopTyping, isMobile])

    // Disable send when there's genuinely nothing to send (mirrors the handleSend guard).
    const nothingToSend = !editorHasContent && files.length === 0 && !hasUploadsInFlight && !hasFailedUploads && !linkedDocument && !stagedGif

    // Scheduling posts the files as they are now, so every upload must have finished.
    const scheduleDisabled = nothingToSend || hasUploadsInFlight || hasFailedUploads

    const [scheduleOpen, setScheduleOpen] = useState(false)
    const openScheduleDialog = useCallback(() => setScheduleOpen(true), [])
    const [scheduleBusy, setScheduleBusy] = useState(false)
    const { mutate: mutateSWR } = useSWRConfig()

    /** Schedule the composed message for later. Plain POST — no optimistic bubble, no
     *  outbox: nothing should appear in the stream until the server delivers it. */
    const handleSchedulePick = useCallback((pick: SchedulePick) => {
        if (!editor || scheduleDisabled || scheduleBusy) return
        if (editorHasContent) linkifyBeforeSend(editor)
        const html = editor.getHTML()
        // The GIF goes below the text, as it does in a send.
        const gifHtml = toGifHtml(stagedGif)
        setScheduleBusy(true)
        call.post("raven.api.scheduled_message.create_scheduled_message", {
            channel_id: channelID,
            text: (editorHasContent ? html : "") + gifHtml || undefined,
            scheduled_time: pick.serverTime,
            files: toOutgoingFiles(files),
            linked_message: replyTo?.name,
            link_doctype: linkedDocument?.doctype,
            link_document: linkedDocument?.docname,
            send_silently: pick.sendSilently,
        }).then(() => {
            setScheduleOpen(false)
            // The composer stays editable while the request runs: clear only what was
            // scheduled, so anything typed or attached meanwhile survives.
            if (editor.getHTML() === html) {
                editor.commands.clearContent()
                persistDraft.cancel()
                saveDraft(channelID, "")
            }
            setFiles((current) => current.filter((file) => !files.includes(file)))
            setReplyTo((current) => (current === replyTo ? null : current))
            setLinkedDocument((current) => (current === linkedDocument ? null : current))
            setStagedGif((current) => (current === stagedGif ? null : current))
            // KLIPY counts the share now: the server delivers the message later, with no client to report it.
            if (stagedGif && gifHtml) registerShare(stagedGif.gif.slug, stagedGif.query)
            stopTyping()
            // Badge + list revalidate NOW — the realtime nudge can lag behind our own action.
            mutateSWR((key) => typeof key === "string" && key.startsWith(SCHEDULED_MESSAGES_KEY))
            toast.success(_("Scheduled for {0}", [pick.label]))
            if (!isMobile) editor.commands.focus()
        }).catch((error) => {
            // Composer content is untouched — the user can retry or send normally.
            errorResponseToast(_("Could not schedule your message"), error)
        }).finally(() => setScheduleBusy(false))
    }, [editor, scheduleDisabled, scheduleBusy, editorHasContent, files, replyTo, linkedDocument, stagedGif, call, channelID, setFiles, setReplyTo, setLinkedDocument, setStagedGif, persistDraft, stopTyping, isMobile, mutateSWR])

    // Quiet hours: in "auto" mode every send defaults to silent (the send
    // button advertises it and offers the loud override) — resolved HERE, the
    // one dispatch gate, so Enter, the button, and held sends all agree.
    const quietSendMode = useQuietSendMode()

    const voice = useVoiceRecording({ channelID, editor, quietSendMode, stopTyping, covered })
    const { recording } = voice
    const clearReply = useCallback(() => setReplyTo(null), [setReplyTo])
    const share = useLocationShare({ channelID, quietSendMode, stopTyping, replyTo, clearReply })
    const contactShare = useContactShare({ channelID, quietSendMode, stopTyping, replyTo, clearReply })
    const contactSharingEnabled = canShareContact() && siteHasFeature("contact_messages")

    // A shared file is handed over once for this channel: .vcf cards open the contact sheet.
    useEffect(() => {
        const shared = consumeSharedFiles(channelID)
        if (!shared.length) return
        if (!siteHasFeature("contact_messages")) {
            onAddFile(shared)
            return
        }
        const vcards = shared.filter(isVCardFile)
        const attachments = shared.filter((file) => !isVCardFile(file))
        if (attachments.length) onAddFile(attachments)
        if (!vcards.length) return
        const unreadable = () => toast.error(_("Couldn't read the shared contacts. Share them again from Contacts."))
        void readSharedContacts(vcards)
            .then(({ contacts, empty, unreadable: unread }) => {
                if (!contacts.length) {
                    if (unread) return unreadable()
                    return toast.error(
                        empty === 1
                            ? _("This contact has no phone number or email to share. Add one in Contacts, then share again.")
                            : _("These contacts have no phone number or email to share. Add one in Contacts, then share again."),
                    )
                }
                if (empty === 1) toast.info(_("1 contact had no phone number or email and was left out"))
                else if (empty > 1) toast.info(_("{0} contacts had no phone number or email and were left out", [String(empty)]))
                if (contacts.length > MAX_SHARED_CONTACTS)
                    toast.info(_("Only the first {0} contacts were added. Share the rest in another message.", [String(MAX_SHARED_CONTACTS)]))
                contactShare.share(contacts.slice(0, MAX_SHARED_CONTACTS))
            })
            .catch(unreadable)
    }, [channelID])

    // Contains a failed picker load here; a lazy rejection stays cached until reload.
    const handlePickerError = useCallback(() => {
        share.setOpen(false)
        toast.error(_("Couldn't open location. Reload the page and try again."))
    }, [share.setOpen])

    /** Desktop: a picked GIF is added to the draft. It goes out with the next send, like a file. */
    const stageGif = useCallback((gif: KlipyGif, query: string) => {
        setStagedGif({ gif, query })
        editor?.commands.focus()
    }, [setStagedGif, editor])

    /** Mobile: a picked GIF goes out at once as a message of its own. The draft and staged files stay. */
    const sendGif = useCallback((gif: KlipyGif, query: string) => {
        // Never null here: tiles show only GIFs buildGifHtml can build (see pickPreview).
        const content = buildGifHtml(gif)
        if (!content) return
        // While a send waits on uploads the reply is its own: dispatchSend reads replyTo when it goes out.
        const reply = pendingSend ? null : replyTo
        enqueueSend(call, { channelID, batchId: randomUUID(), owner: currentUser, content, files: [], ...replyContext(reply), sendSilently: quietSendMode === "auto" ? true : undefined })
        if (reply) setReplyTo(null)
        registerShare(gif.slug, query)
    }, [call, channelID, currentUser, pendingSend, replyTo, setReplyTo, quietSendMode])
    // The site's KLIPY key turns GIFs on. Mobile has no Settings to add one in, so its tile waits for the key.
    const klipyEnabled = !!getKlipyConfig()

    const handleSend = useCallback((opts?: { sendSilently?: boolean }) => {
        // A schedule in flight owns the composer's content; sending it too would deliver it twice.
        if (!editor || scheduleBusy) return
        // Nothing to send — no meaningful text/content, no uploaded files, nothing staged.
        if (!editorHasContent && files.length === 0 && !hasUploadsInFlight && !hasFailedUploads && !linkedDocument && !stagedGif) return

        // ?? keeps explicit choices: {sendSilently: false} is the loud
        // override from the quiet-hours menu, and stays false.
        const sendSilently = opts?.sendSilently ?? (quietSendMode === "auto" ? true : undefined)

        // Files are still uploading: hold the send. An effect dispatches it once
        // every upload settles, so the in-flight files aren't dropped. The
        // RESOLVED flag is held — what the user asked for at click time wins,
        // even if quiet hours end while the uploads finish.
        if (hasUploadsInFlight) {
            setPendingSend({ sendSilently })
            return
        }

        // A failed upload blocks a DIRECT send too, not just a held one — the
        // user staged that file as part of this message, so sending without it
        // quietly ships something different from what they wrote. Same toast
        // as the held path (below) so the two flows can't drift.
        if (hasFailedUploads) {
            toast.error(_("Some files failed to upload. Remove them and try again."))
            return
        }

        dispatchSend({ sendSilently })
    }, [editor, scheduleBusy, editorHasContent, files, hasUploadsInFlight, hasFailedUploads, linkedDocument, stagedGif, dispatchSend, setPendingSend, quietSendMode])

    // Held send: once uploads settle, dispatch (or back off if any failed so the
    // user can remove the bad file and retry — we never quietly send without it).
    useEffect(() => {
        if (!pendingSend || hasUploadsInFlight) return
        const heldOpts = pendingSend
        setPendingSend(false)
        if (hasFailedUploads) {
            toast.error(_("Some files failed to upload. Remove them and send again."))
            return
        }
        dispatchSend(heldOpts)
    }, [pendingSend, hasUploadsInFlight, hasFailedUploads, dispatchSend, setPendingSend])

    useEffect(() => {
        sendRef.current = handleSend
    }, [handleSend])

    // When a reply is started (from a message's Reply action), focus the composer.
    // Desktop only here: on mobile the focus happens synchronously at the GESTURE
    // site (swipe-to-reply / sheet Reply action, via focusComposer) — iOS only
    // raises the keyboard for focus() calls made inside a user gesture, and this
    // effect runs after paint, outside it.
    useEffect(() => {
        if (replyTo && !isMobile) editor?.commands.focus()
    }, [replyTo, editor, isMobile])

    // Keeps the reply banner's content rendered while its collapse animates out.
    const lastReplyRef = useRef<typeof replyTo>(null)
    if (replyTo) lastReplyRef.current = replyTo
    const replyDisplay = replyTo ?? lastReplyRef.current

    // Expose this channel's composer focus so the pane-level FileDropZone (and any other
    // attach path outside this subtree) can refocus the editor after a drop.
    useEffect(() => {
        if (!editor) return
        return registerComposerFocus(channelID, () => editor.commands.focus())
    }, [channelID, editor])

    const cancelReply = useCallback(() => {
        setReplyTo(null)
        if (!isMobile) {
            editor?.commands.focus()
        }
    }, [setReplyTo, editor, isMobile])

    // The set of @-mentioned user ids in the draft, as a stable joined string so this
    // only re-renders when the mention set changes (not on every keystroke). Drives
    // the on-leave / non-member warning banner.
    const mentionedKey = useEditorState({
        editor,
        selector: ({ editor }) => {
            if (!editor) return ""
            const ids = new Set<string>()
            editor.state.doc.descendants((node) => {
                if (node.type.name === "userMention" && node.attrs.id) ids.add(node.attrs.id as string)
            })
            return Array.from(ids).sort().join(",")
        },
    })
    const mentionedIds = useMemo(() => (mentionedKey ? mentionedKey.split(",") : []), [mentionedKey])

    // Read-only mode (e.g. the site is mid-update): block sending entirely and explain
    // why, in place of the composer. Checked after the hooks above so we don't break
    // the hooks order. App-wide write-blocking is a later, broader effort.
    if (isInReadOnlyMode()) {
        return (
            <div className="md:p-3 w-full">
                <div className="flex flex-col items-center justify-center gap-2 md:rounded-lg rounded-none md:border border-t border-outline-gray-2 bg-surface-gray-1 md:px-3 px-4 py-4 standalone:pb-[max(var(--inset-bottom),1rem)] text-sm text-ink-gray-6">
                    <span className="text-p-base text-center">{_("The site is in read-only mode right now. Please wait while the site is being updated.")}</span>
                </div>
            </div>
        )
    }

    return (
        <form
            ref={ref}
            onSubmit={(e) => {
                e.preventDefault()
                handleSend()
            }}
            className={cn("relative md:px-3 md:pb-3 w-full flex flex-col gap-1.5")}
        >
            {/* Absolute overlay above the form — the stream's bottom padding (pb-4)
                gives it room, so it reads as sitting in the gap, not over content */}
            <TypingIndicator channelID={channelID} />
            {/* Schedule-send picker — rendered once at the composer root. */}
            <ScheduleSendDialog
                open={scheduleOpen}
                onOpenChange={setScheduleOpen}
                onConfirm={handleSchedulePick}
                // Built only while the dialog is up — getHTML() on every composer
                // keystroke would be wasted work.
                preview={scheduleOpen ? {
                    text: (editor && editorHasContent ? editor.getHTML() : "") + toGifHtml(stagedGif) || undefined,
                    files: toOutgoingFiles(files),
                    reply_preview: replyTo ? toReplyDetails(replyTo) : null,
                    link_doctype: linkedDocument?.doctype,
                    link_document: linkedDocument?.docname,
                } : undefined}
                busy={scheduleBusy}
            />
            {/* Mounted only while open, so Leaflet stays off the typing path. */}
            {share.open && (
                <PickerBoundary onError={handlePickerError}>
                    <Suspense fallback={null}>
                        <LocationPicker open onOpenChange={share.setOpen} onSend={share.send} />
                    </Suspense>
                </PickerBoundary>
            )}
            {contactShare.sheet}
            <QuietHoursBanner mode={quietSendMode} />
            {/* Pending scheduled messages for this channel or thread. */}
            <ScheduledMessagesBanner channelID={channelID} />
            {/* Warning banner is only shown for primary channels, not DMs, threads in DMs. */}
            {!isDM && mentionedIds.length > 0 && <MentionWarningBanner channelID={parentChannelID ?? channelID} mentionedIds={mentionedIds} isThread={parentChannelID ? true : false} />}
            {/* Outer wrapper carries data-raven-editor and is the popup anchor: the
                mention/emoji/#/: popups append here and sit `bottom-full` (ABOVE the box),
                so they must NOT be clipped. The inner box keeps overflow-y-hidden so the
                formatting toolbar's square top corners stay within the rounded border. */}
            <div data-raven-editor className="relative w-full">
                <div className="w-full md:rounded-lg md:border border-outline-gray-2 shadow-outline-base bg-surface-base focus-within:border-outline-gray-3 overflow-y-hidden">
                    <TooltipProvider>

                        {editor && showFormatting && !isMobile && (
                            <div inert={recording} className={cn(recording && RECORDING_DISABLED)}>
                                <EditorFormattingToolbar
                                    editor={editor}
                                    linkSignal={linkSignal}
                                    onLinkConsumed={() => setLinkSignal(0)}
                                />
                            </div>
                        )}
                        {/* Reply banner slides open/closed (grid-rows 0fr↔1fr — the
                            animatable "height:auto"). The last reply is snapshotted so
                            the banner keeps its content while collapsing out. */}
                        <div className={cn("grid transition-[grid-template-rows] duration-200 ease-out", replyTo ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                            <div className="min-h-0 overflow-hidden">
                                {replyDisplay && <ReplyPreviewBanner details={toReplyDetails(replyDisplay)} onCancel={cancelReply} showFormatting={showFormatting} />}
                            </div>
                        </div>
                        <LinkedDocumentBanner channelID={channelID} />
                        {/* Locked while scheduling: removing a file deletes it on the server while the request still sends it. */}
                        <div inert={scheduleBusy} className="contents">
                            <InputFileList channelID={channelID} />
                        </div>
                        <StagedGifBanner channelID={channelID} />
                        {/* Reserve the editor's min-height before it mounts (EditorContent is
                            empty until `editor` is ready) so the composer — and the stream's
                            height — don't jump on channel open. Same class as the editor surface. */}
                        {isMobile ? (
                            <>
                            {recording && (
                                <div className="border-t border-outline-gray-2 bg-surface-base">
                                    <VoiceComposer ref={voice.composerRef} layout="row" onSend={voice.send} onClose={voice.close} />
                                </div>
                            )}
                            {/*
                            Mobile is a single row: [+] · editor · send. The `[&_.tiptap]` overrides
                            deliberately replace the editor surface's default EDITOR_CLASS heights
                            (EDITOR_MIN_H etc.) with a compact one-line-that-grows box — these values
                            are mobile-specific and intentionally NOT tied to EDITOR_MIN_H.
                            Unequal paddings are added to make the entire thing optically balanced since the Plus button is bare (ghost) and does not have a structure.
                            max(inset, 0.75rem): iOS reports the 34px home-indicator inset, but
                            Android Chrome reports 0 (content doesn't extend under the nav bar),
                            which left the composer flush against the screen bottom. Keyboard
                            open → no override: the row's own py-2 gives a little breathing
                            room above the keyboard. Native never resizes the page for the
                            keyboard: --keyboard-height (set by the keyboard plugin) lifts the row.
                            */}
                            <div className={cn("flex items-end gap-0 pe-2 ps-1 py-2 border-t border-outline-gray-2 bg-surface-base mb-[var(--keyboard-height,0px)]", isMobile && !keyboardOpen && "standalone:pb-[max(var(--inset-bottom),0.75rem)]", recording && "hidden")}>
                                <div className="flex items-center justify-center h-10">
                                    <MobileComposerActions
                                        channelID={channelID}
                                        onPickGif={klipyEnabled ? sendGif : undefined}
                                        onRecord={canRecordVoice() ? voice.start : undefined}
                                        onShareLocation={canShareLocation() ? share.openPicker : undefined}
                                        onShareContact={contactSharingEnabled ? contactShare.start : undefined}
                                    />
                                </div>
                                <div className="flex-1 min-w-0 dark:bg-surface-elevation-2 bg-surface-gray-1 rounded-2xl [&_.tiptap]:min-h-10 [&_.tiptap]:max-h-64 [&_.tiptap]:overflow-y-auto [&_.tiptap]:py-2">
                                    <EditorContent editor={editor} />
                                </div>
                                <div className="flex items-center justify-center h-10 ms-1.5">
                                    {/* Slack-style: an idle, empty composer offers voice; focusing it offers Send. */}
                                    {canRecordVoice() && !keyboardOpen && nothingToSend ? (
                                        <VoiceNoteButton onRecord={voice.start} onHold={voice.startHold} size="lg" variant="solid" />
                                    ) : (
                                        <SendButton
                                            onSend={handleSend}
                                            onSendSilently={() => handleSend({ sendSilently: true })}
                                            onSendLoud={() => handleSend({ sendSilently: false })}
                                            quietMode={quietSendMode}
                                            onSchedulePick={handleSchedulePick}
                                            onScheduleSend={openScheduleDialog}
                                            scheduleDisabled={scheduleDisabled}
                                            loading={!!pendingSend || scheduleBusy}
                                            loadingText={scheduleBusy ? _("Scheduling...") : undefined}
                                            disabled={nothingToSend}
                                        />
                                    )}
                                </div>

                            </div>
                            </>
                        ) : (
                            <>
                                {/* Kept mounted while recording so the draft and its undo history survive */}
                                <div className={cn(EDITOR_MIN_H, recording && "hidden")}>
                                    <EditorContent editor={editor} />
                                </div>
                                {recording && (
                                    // The recorder takes the editor's place; the toolbar stays, inert, and Send sends the note.
                                    <VoiceComposer
                                        layout="inline"
                                        onSend={voice.send}
                                        onClose={voice.close}
                                        sendSlot={voice.sendSlot}
                                        renderSend={(control) => (
                                            <SendButton
                                                onSend={() => control.send()}
                                                onSendSilently={() => control.send({ sendSilently: true })}
                                                onSendLoud={() => control.send({ sendSilently: false })}
                                                quietMode={quietSendMode}
                                                onSchedulePick={handleSchedulePick}
                                                onScheduleSend={openScheduleDialog}
                                                scheduleDisabled
                                                loading={control.sending}
                                                disabled={control.disabled}
                                            />
                                        )}
                                    />
                                )}
                                <div className="flex items-center gap-1 px-1 pb-1">
                                    {/* While recording every action but Send is inert */}
                                    <div inert={recording} className={cn("flex items-center gap-1", recording && RECORDING_DISABLED)}>
                                        <AddFileButton channelID={channelID} onAfterAttach={() => editor?.commands.focus()} />
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    isIconButton
                                                    aria-label={_("Formatting")}
                                                    aria-pressed={showFormatting}
                                                    onClick={() => {
                                                        setShowFormatting((v) => !v)
                                                        editor?.commands.focus()
                                                    }}
                                                    className={cn(showFormatting && "bg-surface-gray-3 text-ink-gray-9")}
                                                >
                                                    <Type />
                                                </Button>
                                            </TooltipTrigger>
                                            <TooltipContent>{_("Formatting")}</TooltipContent>
                                        </Tooltip>
                                        <Separator orientation="vertical" className="mx-1 h-4!" />
                                        {editor && <MentionButton editor={editor} />}
                                        {editor && <EmojiPickerButton editor={editor} />}
                                        <GifPickerButton onPick={stageGif} />
                                        <Separator orientation="vertical" className="mx-1 h-4!" />
                                        <CreatePollDialog channelID={channelID} />
                                        <AttachFrappeDocumentDialog channelID={channelID} />
                                        {(canRecordVoice() || canShareLocation() || contactSharingEnabled) && (
                                            <Separator orientation="vertical" className="mx-1 h-4!" />
                                        )}
                                        {canRecordVoice() && <VoiceNoteButton onRecord={voice.start} />}
                                        {canShareLocation() && <ShareLocationButton onClick={share.openPicker} />}
                                        {contactSharingEnabled && <ShareContactButton onClick={contactShare.start} />}
                                    </div>
                                    <div className="flex-1" />
                                    {recording ? (
                                        <div ref={voice.setSendSlot} className="contents" />
                                    ) : (
                                        <SendButton
                                            onSend={handleSend}
                                            onSendSilently={() => handleSend({ sendSilently: true })}
                                            onSendLoud={() => handleSend({ sendSilently: false })}
                                            quietMode={quietSendMode}
                                            onSchedulePick={handleSchedulePick}
                                            onScheduleSend={openScheduleDialog}
                                            scheduleDisabled={scheduleDisabled}
                                            loading={!!pendingSend || scheduleBusy}
                                            loadingText={scheduleBusy ? _("Scheduling...") : undefined}
                                            disabled={nothingToSend}
                                        />
                                    )}
                                </div>
                            </>
                        )}
                    </TooltipProvider>
                </div>
            </div>
        </form>
    )
})

ChatInput.displayName = "ChatInput"

export default ChatInput
