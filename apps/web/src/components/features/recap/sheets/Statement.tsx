import type { CSSProperties, ReactNode } from "react"
import { withElements } from "@lib/translate"

type StatementProps = { sentence: string; figure: ReactNode; inline?: ReactNode[]; tailDelay: string }

/**
 * A sheet's opening sentence, set around its big figure: the words before `{0}` lead in, the words after it close.
 * A single closing word sits beside the figure. More words go on their own line below it.
 * Pass `_("…")` in: one string for the whole sentence lets each language order it. `inline` fills `{1}` onward.
 */
export function Statement({ sentence, figure, inline = [], tailDelay }: StatementProps) {
    const [lead, tail] = sentence.split("{0}").map((words) => words.trim())
    const elements = [figure, ...inline]
    const closing = tail && <p className="title sm" data-in="blur" style={{ "--d": tailDelay } as CSSProperties}>{withElements(tail, elements)}</p>
    return (
        <>
            {lead && <p className="lead" data-in="blur">{withElements(lead, elements)}</p>}
            {tail && !/\s/.test(tail) ? <div className="stat">{figure}{closing}</div> : <>{figure}{closing}</>}
        </>
    )
}
