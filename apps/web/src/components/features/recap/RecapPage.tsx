import { useEffect, useRef, useState, type ComponentType } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useAtomValue } from "jotai"
import { Dialog as DialogPrimitive } from "radix-ui"
import { toast } from "sonner"
import _ from "@lib/translate"
import { useIsMobile } from "@hooks/use-mobile"
import { useMobileBack } from "@hooks/useMobileBack"
import { hapticTap } from "@utils/haptics"
import { useMarkRecapViewed, useRecordRecapEvent, useYearRecap } from "@hooks/useYearRecap"
import { sheetIds, type SheetId } from "./sheets"
import type { Frame, RecapData, SheetProps, YearRecap } from "./types"
import { RecapStage, type RecapStageHandle } from "./stage/RecapStage"
import { Pager, RecapChrome } from "./RecapChrome"
import { sheetShell } from "./sheets/shell"
import { useRecapSound } from "./sound/useRecapSound"
import { sectionAfter, sectionFor } from "./sound/sections"
import { quizAnsweredAtom } from "./motion/quiz"
import { CoverSheet } from "./sheets/CoverSheet"
import { TotalSheet } from "./sheets/TotalSheet"
import { QuietSheet } from "./sheets/QuietSheet"
import { PeopleSheet } from "./sheets/PeopleSheet"
import { ChannelsSheet } from "./sheets/ChannelsSheet"
import { ThreadsSheet, YourThreadsSheet } from "./sheets/ThreadsSheet"
import { ImagesSheet } from "./sheets/ImagesSheet"
import { MemesSheet } from "./sheets/MemesSheet"
import { LinksSheet } from "./sheets/LinksSheet"
import { MusicSheet } from "./sheets/MusicSheet"
import { PollsSheet } from "./sheets/PollsSheet"
import { TopPollsSheet } from "./sheets/TopPollsSheet"
import { ReactedSheet } from "./sheets/ReactedSheet"
import { UpdatesSheet } from "./sheets/UpdatesSheet"
import { FinaleSheet } from "./finale/FinaleSheet"
import "./recap.css"
import "./sheets/sheets.css"
import "./finale/finale.css"

const SHEETS: Record<Exclude<SheetId, "finale">, ComponentType<SheetProps>> = {
    cover: CoverSheet,
    total: TotalSheet,
    people: PeopleSheet,
    channels: ChannelsSheet,
    threads: ThreadsSheet,
    "your-threads": YourThreadsSheet,
    images: ImagesSheet,
    memes: MemesSheet,
    links: LinksSheet,
    music: MusicSheet,
    polls: PollsSheet,
    "top-polls": TopPollsSheet,
    reacted: ReactedSheet,
    quiet: QuietSheet,
    updates: UpdatesSheet,
}

/** The year recap: a full-screen modal stack of sheets over the app. Escape closes it through the dialog. */
export default function RecapPage() {
    const { recap, error } = useYearRecap()
    const frame: Frame = useIsMobile() ? "phone" : "desktop"
    const close = useMobileBack("/", { repairStack: false })
    const contentRef = useRef<HTMLDivElement>(null)
    useLeaveWhenUnavailable(recap, error)
    const ready = readyRecap(recap)
    const markViewed = useMarkViewedOnce(ready)
    useRecordOpened(ready)

    return (
        <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) close() }}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Content
                    ref={contentRef}
                    className="recap fixed inset-0 z-50"
                    data-frame={frame}
                    aria-describedby={undefined}
                    onInteractOutside={(event) => event.preventDefault()}
                    onOpenAutoFocus={(event) => {
                        // Focus the recap itself, so no control shows a ring and the first Tab reaches the sound button.
                        event.preventDefault()
                        contentRef.current?.focus({ preventScroll: true })
                    }}
                >
                    <DialogPrimitive.Title className="sr-only">{_("Your year on Raven")}</DialogPrimitive.Title>
                    <RecapSheets recap={ready} year={recap?.available ? recap.year : undefined} frame={frame} onClose={close} onFinish={markViewed} />
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}

type RecapSheetsProps = { recap?: RecapData; year?: number; frame: Frame; onClose: () => void; onFinish: () => void }

/** The sheet last shown, by history entry. The app shell remounts its page when the width crosses the phone boundary, and the recap carries on from here. */
let lastShown = { entry: "", index: 0 }

/** The stack of sheets; until the recap is ready, the cover alone, counting, with no way forward. */
function RecapSheets({ recap, year, frame, onClose, onFinish }: RecapSheetsProps) {
    const stageRef = useRef<RecapStageHandle>(null)
    const thumbRef = useRef<HTMLSpanElement>(null)
    const entry = useLocation().key
    const [index, setIndex] = useState(lastShown.entry === entry ? lastShown.index : 0)
    // The last sheet landed on: its section is the one that plays.
    const [landedIndex, setLandedIndex] = useState(index)
    const ids = sheetIds(recap)
    const recordEvent = useRecordRecapEvent()
    // Reaching the last sheet marks the recap viewed and is reported once, however often it is watched again.
    const finished = useRef(false)
    const showIndex = (next: number, landed: boolean) => {
        lastShown = { entry, index: next }
        setIndex(next)
        if (!landed) return
        setLandedIndex(next)
        if (frame === "phone" && next !== index) hapticTap()
        if (ids[next] !== "finale" || finished.current) return
        finished.current = true
        recordEvent("finished")
        onFinish()
    }
    const answered = useAtomValue(quizAnsweredAtom)
    const sound = useRecapSound(sectionFor(ids[landedIndex] ?? "cover", answered), sectionAfter(ids, landedIndex, answered))
    const renderSheet = (id: SheetId, live: boolean) => {
        if (!recap) return <CoverSheet frame={frame} live={live} />
        if (id === "finale") return <FinaleSheet recap={recap} frame={frame} live={live} onReplay={() => stageRef.current?.go(0)} />
        const Sheet = SHEETS[id]
        return <Sheet recap={recap} frame={frame} live={live} />
    }
    return (
        <>
            <RecapStage ref={stageRef} ids={ids} frame={frame} startIndex={index} renderSheet={renderSheet} onIndexChange={showIndex} thumbRef={thumbRef} />
            <RecapChrome year={year} soundOn={sound.on} onToggleSound={sound.toggle} onClose={onClose} />
            {recap && <Pager index={index} ids={ids} frame={frame} onGo={(target) => stageRef.current?.go(target)} onStep={(delta) => stageRef.current?.step(delta)} thumbRef={thumbRef} />}
            {ids[index] && <p className="sr-only" aria-live="polite">{sheetShell(ids[index]).label}</p>}
        </>
    )
}

function readyRecap(recap: YearRecap | undefined): RecapData | undefined {
    return recap?.available ? recap : undefined
}

/** Sends the viewer home when the recap is unavailable or fails to load. */
function useLeaveWhenUnavailable(recap: YearRecap | undefined, error: unknown) {
    const navigate = useNavigate()
    const unavailable = !!recap && !recap.available
    useEffect(() => {
        if (!error && !unavailable) return
        if (error) toast.error(_("Couldn't load your recap. Try again in a while."))
        navigate("/", { replace: true })
    }, [error, unavailable])
}

/** Marks a qualifying, unviewed recap viewed. The caller runs it when the last sheet is reached; it acts once. */
function useMarkViewedOnce(recap: RecapData | undefined): () => void {
    const markViewed = useMarkRecapViewed()
    const marked = useRef(false)
    const shouldMark = !!recap && recap.qualifies && !recap.viewed
    return () => {
        if (!shouldMark || marked.current) return
        marked.current = true
        markViewed()
    }
}

/** Set once the open is reported. The page can mount more than once in a visit. */
let openReported = false

/** Reports that a qualifying recap was opened, once each time the app loads. */
function useRecordOpened(recap: RecapData | undefined) {
    const recordEvent = useRecordRecapEvent()
    const opened = !!recap && recap.qualifies
    useEffect(() => {
        if (!opened || openReported) return
        openReported = true
        recordEvent("opened")
    }, [opened])
}
