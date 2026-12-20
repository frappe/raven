import type { SheetId } from "../sheets"

/** Sheets without music of their own. Each plays the section of the sheet it follows, so the loop carries on. */
const BORROWED = { "your-threads": "threads", memes: "images", music: "links", "top-polls": "polls" } as const
type BorrowingSheet = keyof typeof BORROWED

export type SectionId = Exclude<SheetId, BorrowingSheet> | "people-answer"

const SECTION_URLS = import.meta.glob<string>("./sections/*.mp3", { eager: true, query: "?url", import: "default" })

/** Sections whose file holds a one-off opening, as long as the loop, ahead of the loop. */
const WITH_OPENING: ReadonlySet<SectionId> = new Set(["people-answer", "finale"])

/** Whether a section starts with an opening of its own, and so from its top. */
export function hasOpening(section: SectionId): boolean {
    return WITH_OPENING.has(section)
}

/** The address of a section's audio file. */
export function sectionUrl(section: SectionId): string {
    return SECTION_URLS[`./sections/${section}.mp3`]
}

/** The section a sheet plays; the people sheet has a second one for its answer. */
export function sectionFor(sheet: SheetId, quizAnswered: boolean): SectionId {
    if (sheet === "people" && quizAnswered) return "people-answer"
    return sheet in BORROWED ? BORROWED[sheet as BorrowingSheet] : (sheet as SectionId)
}

/** The section to have ready next: the quiz's answer while it is asking, otherwise the following sheet's. */
export function sectionAfter(ids: SheetId[], index: number, quizAnswered: boolean): SectionId | undefined {
    if (ids[index] === "people" && !quizAnswered) return "people-answer"
    const next = ids[index + 1]
    return next && sectionFor(next, quizAnswered)
}
