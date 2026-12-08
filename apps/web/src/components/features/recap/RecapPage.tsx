import { useEffect, useRef, useState, type ComponentType } from "react"
import { useNavigate } from "react-router-dom"
import { Dialog as DialogPrimitive } from "radix-ui"
import { toast } from "sonner"
import _ from "@lib/translate"
import { useIsMobile } from "@hooks/use-mobile"
import { useMarkRecapViewed, useYearRecap } from "@hooks/useYearRecap"
import { sheetIds, type SheetId } from "./sheets"
import type { Frame, RecapData, SheetProps, YearRecap } from "./types"
import { RecapStage, SheetShell, type RecapStageHandle } from "./stage/RecapStage"
import { Pager, RecapChrome } from "./RecapChrome"
import { sheetShell } from "./sheets/shell"
import { CoverSheet } from "./sheets/CoverSheet"
import { TotalSheet } from "./sheets/TotalSheet"
import { QuietSheet } from "./sheets/QuietSheet"
import { UpdatesSheet } from "./sheets/UpdatesSheet"
import "./recap.css"
import "./sheets/sheets.css"

const SHEETS: Record<SheetId, ComponentType<SheetProps>> = {
    cover: CoverSheet,
    total: TotalSheet,
    quiet: QuietSheet,
    updates: UpdatesSheet,
}

/** The year recap: a full-screen modal stack of sheets over the app. Escape closes it through the dialog. */
export default function RecapPage() {
    const { recap, error } = useYearRecap()
    const frame: Frame = useIsMobile() ? "phone" : "desktop"
    const navigate = useNavigate()
    const close = () => navigate("/")
    const contentRef = useRef<HTMLDivElement>(null)
    useLeaveWhenUnavailable(recap, error)
    const ready = readyRecap(recap)
    useMarkViewedOnce(ready)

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
                        // Focus the recap itself, so no control shows a ring and the first Tab reaches Close.
                        event.preventDefault()
                        contentRef.current?.focus({ preventScroll: true })
                    }}
                >
                    <DialogPrimitive.Title className="sr-only">{_("Your year on Raven")}</DialogPrimitive.Title>
                    {ready ? <RecapSheets recap={ready} frame={frame} onClose={close} /> : <CountingCover year={recap?.available ? recap.year : undefined} frame={frame} onClose={close} />}
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    )
}

type ViewProps = { frame: Frame; onClose: () => void }

function RecapSheets({ recap, frame, onClose }: ViewProps & { recap: RecapData }) {
    const stageRef = useRef<RecapStageHandle>(null)
    const thumbRef = useRef<HTMLSpanElement>(null)
    const [index, setIndex] = useState(0)
    const ids = sheetIds(recap)
    const renderSheet = (id: SheetId) => {
        const Sheet = SHEETS[id]
        return <Sheet recap={recap} frame={frame} />
    }
    return (
        <>
            <RecapStage ref={stageRef} ids={ids} frame={frame} renderSheet={renderSheet} onIndexChange={setIndex} thumbRef={thumbRef} />
            <RecapChrome year={recap.year} onClose={onClose} />
            <Pager index={index} ids={ids} frame={frame} onGo={(target) => stageRef.current?.go(target)} onStep={(delta) => stageRef.current?.step(delta)} thumbRef={thumbRef} />
            {ids[index] && <p className="sr-only" aria-live="polite">{sheetShell(ids[index]).label}</p>}
        </>
    )
}

/** Until the recap is ready: the cover alone, with no way forward. */
function CountingCover({ year, frame, onClose }: ViewProps & { year?: number }) {
    return (
        <>
            <div className="stage">
                <SheetShell id="cover" index={0} className="near live">
                    <CoverSheet frame={frame} />
                </SheetShell>
            </div>
            <RecapChrome year={year} onClose={onClose} />
        </>
    )
}

function readyRecap(recap: YearRecap | undefined): RecapData | undefined {
    return recap && recap.available && !("pending" in recap) ? recap : undefined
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

/** Marks the recap viewed the first time a qualifying, unviewed recap is on screen. */
function useMarkViewedOnce(recap: RecapData | undefined) {
    const markViewed = useMarkRecapViewed()
    const marked = useRef(false)
    const shouldMark = !!recap && recap.qualifies && !recap.viewed
    useEffect(() => {
        if (!shouldMark || marked.current) return
        marked.current = true
        markViewed()
    }, [shouldMark])
}
