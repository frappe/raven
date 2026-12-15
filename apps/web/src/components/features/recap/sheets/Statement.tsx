import type { CSSProperties, ReactNode } from "react"
import { withElements } from "@lib/translate"

type StatementProps = { sentence: string; figure: ReactNode; inline?: ReactNode[]; tailDelay: string }

/**
 * A sheet's opening sentence, set around its big figure: the words before `{0}` lead in, the words after it close.
 * Pass `_("…")` in: one string for the whole sentence lets each language order it. `inline` fills `{1}` onward.
 */
export function Statement({ sentence, figure, inline = [], tailDelay }: StatementProps) {
    const [lead, tail] = sentence.split("{0}").map((words) => words.trim())
    const elements = [figure, ...inline]
    return (
        <>
            {lead && <p className="lead" data-in="blur">{withElements(lead, elements)}</p>}
            {figure}
            {tail && <p className="title sm" data-in="blur" style={{ "--d": tailDelay } as CSSProperties}>{withElements(tail, elements)}</p>}
        </>
    )
}
