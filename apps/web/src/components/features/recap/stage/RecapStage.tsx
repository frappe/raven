import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from "react"
import type { SheetId } from "../sheets"
import type { Frame } from "../types"
import { sheetShell } from "../sheets/shell"
import { SheetStack } from "./SheetStack"

export type RecapStageHandle = { go(index: number): void; step(delta: number): void }

type RecapStageProps = {
    ids: SheetId[]
    frame: Frame
    /** The sheet to open on; read once, when the stage mounts. */
    startIndex: number
    renderSheet: (id: SheetId, live: boolean) => ReactNode
    onIndexChange: (index: number, landed: boolean) => void
    /** The pager's thumb, moved with the scroll each frame. */
    thumbRef: RefObject<HTMLElement | null>
    ref?: Ref<RecapStageHandle>
}

/** A native scroll-snap scroller with one sticky stage that stacks the sheets as you scroll. */
export function RecapStage({ ids, frame, startIndex, renderSheet, onIndexChange, thumbRef, ref }: RecapStageProps) {
    const scrollerRef = useRef<HTMLDivElement>(null)
    const stackRef = useRef<SheetStack | null>(null)
    const indexRef = useRef(startIndex)
    const onIndex = useRef(onIndexChange)
    const [liveIds, setLiveIds] = useState<ReadonlySet<SheetId>>(() => new Set())

    useEffect(() => { onIndex.current = onIndexChange })

    useEffect(() => {
        const scroller = scrollerRef.current
        if (!scroller) return
        const reportIndex = (index: number, landed: boolean) => { indexRef.current = index; onIndex.current(index, landed) }
        const reportLive = (indexes: number[]) => setLiveIds(new Set(indexes.map((index) => ids[index])))
        const stack = new SheetStack({ scroller, thumb: () => thumbRef.current, frame, onIndex: reportIndex, onLive: reportLive })
        stack.start(indexRef.current)
        stackRef.current = stack
        return () => {
            stack.destroy()
            stackRef.current = null
        }
    }, [frame, ids.join()])

    useImperativeHandle(ref, () => ({
        go: (index) => stackRef.current?.go(index),
        step: (delta) => stackRef.current?.step(delta),
    }))

    return (
        <div ref={scrollerRef} className="scroller" tabIndex={-1}>
            <div className="track" style={{ "--n": ids.length } as CSSProperties}>
                <div className="stage">
                    {ids.map((id, index) => (
                        <SheetShell key={id} id={id} index={index}>
                            {renderSheet(id, liveIds.has(id))}
                        </SheetShell>
                    ))}
                </div>
                <div className="slots">
                    {ids.map((id) => <div key={id} className="slot" />)}
                </div>
            </div>
        </div>
    )
}

type SheetShellProps = {
    id: SheetId
    index: number
    children: ReactNode
}

/** The shell around a sheet's content: background, body and the dimming layer. */
function SheetShell({ id, index, children }: SheetShellProps) {
    const shell = sheetShell(id)
    return (
        <section
            className="sheet"
            data-id={id}
            style={{ zIndex: index + 1 }}
            aria-label={shell.label}
            tabIndex={-1}
        >
            <div className="sheet-bg" />
            <div className={`sheet-body ${shell.layout}`}>{children}</div>
            <div className="sheet-dim" />
        </section>
    )
}
