import { useCallback, useRef, useState } from "react"
import { Plus, Camera, Images, FileBox, type LucideIcon, FilesIcon, ChartBar, Video, Mic, ImagePlay, MapPin, UserRound } from "lucide-react"
import { Button } from "@components/ui/button"
import { Drawer, DrawerContent, DrawerDescription, DrawerNested, DrawerTitle, DrawerTrigger } from "@components/ui/drawer"
import { useSetAtom } from "jotai"
import { preparingFilesAtom, useAttachFile, type PreparingFile } from "./useFileInput"
import { CreatePollDialog } from "./CreatePollDialog"
import AttachFrappeDocumentDialog from "./AttachFrappeDocumentDialog"
import { GifSheet } from "./gifs/GifSheet"
import { preconnectKlipy, type KlipyGif } from "@lib/klipy"
import { isAndroid } from "@utils/platform"
import { unlockAudioContext } from "@lib/audioContext"
import _ from "@lib/translate"

/** Numbers each native pick, so its rows are cleared together. */
let pickCount = 0

/**
 * Mobile composer overflow: a single "+" opens a bottom sheet of circle icon
 * tiles (camera / photos / files / poll / document / GIF — WhatsApp-style). The
 * poll/document dialogs and the GIF sheet are driven in controlled mode (they live OUTSIDE the
 * sheet, so closing it before opening them is safe); every attach path funnels
 * through the shared useAttachFile, so size/type validation still applies.
 *
 * The tiles are hidden file inputs whose ATTRIBUTES steer the OS picker:
 *   - camera:  `capture` opens the camera directly — but the two platforms
 *     disagree on the accept value. iOS: accept="image/*,video/*" + capture
 *     opens its camera with BOTH photo and video modes — one tile. Android:
 *     `capture` must resolve to a single camera intent (photo OR video), so a
 *     mixed accept makes Chrome silently DROP capture and open the photo
 *     picker instead — hence two tiles there (Camera / Video), each with a
 *     single-type accept. (One capture per trip; capture inputs don't support
 *     multiple.)
 *   - photos:  accept="image/*,video/*", no capture — straight to the library
 *   - files:   unrestricted. iOS insists on its camera/library/file chooser
 *     here — WebKit's accept handling is broken (rdar 36726477) and no accept
 *     value skips the sheet, so restricting types only costs Android's direct
 *     picker its media files. One extra tap on iOS is a platform limitation.
 *   - iOS app: a WKWebView shows that chooser for photos too, anchored to the
 *     closed sheet, so Photos and Files open native pickers (native/pick.ts).
 */
export const MobileComposerActions = ({
    channelID,
    inEditor = false,
    onPickGif,
    onRecord,
    onShareLocation,
    onShareContact,
}: {
    channelID: string
    /** Inside a scheduled message's editor box: file tiles only (it can't add a poll or a
     *  document) and a toolbar-sized "+" instead of the composer row's large one. */
    inEditor?: boolean
    /** Sends a picked GIF; the GIF tile shows only when it's passed. */
    onPickGif?: (gif: KlipyGif, query: string) => void
    /** Starts a voice note; absent when this device can't record. */
    onRecord?: () => void
    /** Opens the location picker after the sheet closes; absent when this device can't share one. */
    onShareLocation?: () => void
    /** Opens the contact picker after the sheet closes; absent when this device can't share one. */
    onShareContact?: () => void
}) => {
    const [sheetOpen, setSheetOpen] = useState(false)
    // In the edit sheet this sheet stacks on top of it, pushing it back like the other nested sheets.
    const Sheet = inEditor ? DrawerNested : Drawer
    const [pollOpen, setPollOpen] = useState(false)
    const [docOpen, setDocOpen] = useState(false)
    const [gifOpen, setGifOpen] = useState(false)
    const onAddFile = useAttachFile(channelID)
    const setPreparing = useSetAtom(preparingFilesAtom(channelID))
    const cameraInputRef = useRef<HTMLInputElement>(null)
    const videoCaptureRef = useRef<HTMLInputElement>(null)
    const galleryInputRef = useRef<HTMLInputElement>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    // A tile's follow-up starts once the sheet is gone: overlays fight for focus, and the recorder's start-up stalls the exit.
    const afterClose = useRef<(() => void) | null>(null)
    const sheetBody = useCallback(
        () => () => {
            const open = afterClose.current
            afterClose.current = null
            open?.()
        },
        [],
    )

    const iosApp = !!import.meta.env.VITE_NATIVE && window.Capacitor?.getPlatform() === "ios"
    const androidApp = !!import.meta.env.VITE_NATIVE && window.Capacitor?.getPlatform() === "android"
    // The ternary keeps the native chunk out of browser builds entirely.
    const pickNative = import.meta.env.VITE_NATIVE
        ? (kind: "files" | "photos") => {
            const pick = ++pickCount
            const others = (rows: PreparingFile[]) => rows.filter((row) => row.pick !== pick)
            const clear = () => setPreparing(others)
            import("../../../native/pick")
                .then((m) => m.pickNativeFiles(kind, {
                    // Shown only once the picker closes with files on their way, never over the open picker.
                    onClosed: () => setPreparing((rows) => [...others(rows), { id: `${pick}`, pick }]),
                    onNamed: (named) => setPreparing((rows) => [
                        ...others(rows),
                        ...named.map((file, index) => ({ id: `${pick}:${index}`, pick, fileName: file.name, size: file.size })),
                    ]),
                }))
                // Cleared in the same step the files are added, so the rows swap without a gap.
                .then((files) => { clear(); if (files.length) onAddFile(files) })
                .catch(() => { })
                .finally(clear)
        }
        : () => { }

    const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files?.length) onAddFile(e.target.files)
        e.target.value = ""
    }

    const tiles: { icon: LucideIcon; label: string; onSelect: () => void }[] = [
        { icon: Camera, label: _("Camera"), onSelect: () => cameraInputRef.current?.click() },
        // Android only: capture resolves to ONE camera intent, so photo and
        // video capture need separate tiles (see the file inputs below).
        ...(isAndroid ? [{ icon: Video, label: _("Video"), onSelect: () => videoCaptureRef.current?.click() }] : []),
        { icon: Images, label: _("Photos"), onSelect: () => (iosApp ? pickNative("photos") : galleryInputRef.current?.click()) },
        { icon: FilesIcon, label: _("Files"), onSelect: () => (iosApp ? pickNative("files") : fileInputRef.current?.click()) },
        ...(onRecord
            ? [{
                icon: Mic,
                label: _("Voice note"),
                onSelect: () => {
                    // In the tap: iOS only lets audio start from a user gesture.
                    unlockAudioContext()
                    afterClose.current = onRecord
                },
            }]
            : []),
        ...(onShareLocation
            ? [{ icon: MapPin, label: _("Location"), onSelect: () => { afterClose.current = onShareLocation } }]
            : []),
        ...(onShareContact
            ? [{
                icon: UserRound,
                label: _("Contact"),
                onSelect: () => {
                    // The native picker sits above the WebView: open it while the sheet closes, like Photos.
                    // The Android app opens its Phone/Email chooser (a web drawer) instead, so that waits.
                    if (androidApp) afterClose.current = onShareContact
                    else onShareContact()
                },
            }]
            : []),
        ...(inEditor ? [] : [
            { icon: ChartBar, label: _("Poll"), onSelect: () => setPollOpen(true) },
            { icon: FileBox, label: _("Document"), onSelect: () => setDocOpen(true) },
        ]),
        ...(onPickGif ? [{ icon: ImagePlay, label: _("GIF"), onSelect: () => setGifOpen(true) }] : []),
    ]

    return (
        <>
            {isAndroid ? (
                <>
                    <input type="file" accept="image/*" capture="environment" ref={cameraInputRef} className="hidden" onChange={onPicked} />
                    <input type="file" accept="video/*" capture="environment" ref={videoCaptureRef} className="hidden" onChange={onPicked} />
                </>
            ) : (
                <input type="file" accept="image/*,video/*" capture="environment" ref={cameraInputRef} className="hidden" onChange={onPicked} />
            )}
            <input type="file" accept="image/*,video/*" multiple ref={galleryInputRef} className="hidden" onChange={onPicked} />
            <input type="file" multiple ref={fileInputRef} className="hidden" onChange={onPicked} />

            <Sheet
                open={sheetOpen}
                onOpenChange={(open) => {
                    setSheetOpen(open)
                    // The GIF tile is a tap away: open KLIPY's connections now.
                    if (open && onPickGif) preconnectKlipy()
                }}
            >
                <DrawerTrigger asChild>
                    <Button type="button" variant="ghost" size={inEditor ? "sm" : "lg"} isIconButton aria-label={_("More actions")} className={inEditor ? undefined : "rounded-full"}>
                        <Plus className={inEditor ? undefined : "size-8"} />
                    </Button>
                </DrawerTrigger>
                <DrawerContent>
                    <DrawerTitle className="sr-only">{_("Composer actions")}</DrawerTitle>
                    <DrawerDescription className="sr-only">{inEditor ? _("Attach files") : _("Attach files, polls and more")}</DrawerDescription>
                    {/* Circle icon tiles, WhatsApp-style — every option is an icon */}
                    <div ref={sheetBody} className="grid grid-cols-4 gap-x-2 gap-y-6 px-4 pt-6 pb-10">
                        {tiles.map((tile) => (
                            <button
                                key={tile.label}
                                type="button"
                                className="flex flex-col items-center gap-2"
                                onClick={() => {
                                    setSheetOpen(false)
                                    tile.onSelect()
                                }}
                            >
                                <span className="flex size-14 items-center justify-center rounded-full bg-surface-gray-2 transition-colors active:bg-surface-gray-4 dark:bg-surface-elevation-3 dark:active:bg-surface-gray-4">
                                    <tile.icon className="size-6 text-ink-gray-7" />
                                </span>
                                <span className="text-xs text-ink-gray-6">{tile.label}</span>
                            </button>
                        ))}
                    </div>
                </DrawerContent>
            </Sheet>

            {/* Controlled dialogs opened from the sheet rows (triggers hidden). */}
            {!inEditor && (
                <>
                    <CreatePollDialog channelID={channelID} open={pollOpen} onOpenChange={setPollOpen} hideTrigger />
                    <AttachFrappeDocumentDialog channelID={channelID} open={docOpen} onOpenChange={setDocOpen} hideTrigger />
                </>
            )}
            {onPickGif && <GifSheet open={gifOpen} onOpenChange={setGifOpen} onPick={onPickGif} />}
        </>
    )
}
