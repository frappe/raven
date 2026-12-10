import type { Ref } from "react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import _ from "@lib/translate"
import { Button } from "@components/ui/button"
import { BRAND, BrandIcon } from "@components/features/message/renderers/BrandIcons"
import type { SheetId } from "./sheets"
import type { Frame } from "./types"
import { sheetShell } from "./sheets/shell"

type RecapChromeProps = {
    /** Unknown while the recap is still loading. */
    year?: number
    onClose: () => void
}

/** The lockup and close button above the sheets. */
export function RecapChrome({ year, onClose }: RecapChromeProps) {
    return (
        <div className="chrome">
            <Lockup year={year} />
            <Button className="icon-btn" variant="ghost" isIconButton aria-label={_("Close recap")} onClick={onClose}>
                <X aria-hidden="true" />
            </Button>
        </div>
    )
}

/** The Raven mark and name, with the recap's year once it is known. */
export function Lockup({ year }: { year?: number }) {
    return (
        <span className="lockup">
            <BrandIcon brand={BRAND.raven} />
            <span>{_("Raven")}</span>
            {year !== undefined && <span className="yr">{year}</span>}
        </span>
    )
}

type PagerProps = {
    index: number
    /** The sheets in order, one dot each. */
    ids: SheetId[]
    frame: Frame
    onGo: (index: number) => void
    /** Previous and next. */
    onStep: (delta: number) => void
    /** The stage moves the thumb with the scroll. */
    thumbRef: Ref<HTMLSpanElement>
}

/** Side dots on a phone, a pill with arrows on desktop; the thumb marks the current sheet. */
export function Pager({ index, ids, frame, onGo, onStep, thumbRef }: PagerProps) {
    const desktop = frame === "desktop"
    const last = ids.length - 1
    // Laid out left to right in every language, so the chevrons must not mirror.
    return (
        <div className="pager" dir="ltr">
            {desktop && (
                <Button className="icon-btn" variant="ghost" isIconButton aria-label={_("Previous")} aria-disabled={index === 0} onClick={() => index > 0 && onStep(-1)}>
                    <ChevronLeft aria-hidden="true" />
                </Button>
            )}
            <div className="progress">
                {ids.map((id, position) => (
                    <button
                        key={id}
                        className="dot"
                        type="button"
                        aria-label={sheetShell(id).label}
                        aria-current={position === index ? "step" : undefined}
                        tabIndex={desktop ? undefined : -1}
                        onClick={() => onGo(position)}
                    />
                ))}
                <span ref={thumbRef} className="thumb" />
            </div>
            {desktop && (
                <Button className="icon-btn" variant="ghost" isIconButton aria-label={_("Next")} aria-disabled={index === last} onClick={() => index < last && onStep(1)}>
                    <ChevronRight aria-hidden="true" />
                </Button>
            )}
        </div>
    )
}
