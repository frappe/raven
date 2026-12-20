import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type Ref, type RefObject, type TransitionEvent } from "react"
import { Check } from "lucide-react"
import { useSetAtom } from "jotai"
import _ from "@lib/translate"
import { UserAvatar } from "@components/features/message/UserAvatar"
import type { UserData } from "@db"
import { hapticThud } from "@utils/haptics"
import { drawPeopleImage } from "../finale/drawPeopleImage"
import { firstName, formatNumber } from "../format"
import { MessagePersonDialog } from "../MessagePersonDialog"
import { isQuiz, quizAnsweredAtom, quizRows, type QuizRow } from "../motion/quiz"
import type { RecapPerson, SheetProps } from "../types"
import { useGlide } from "../useGlide"

/** Who the viewer messaged most: a quiz with two or more people, the answer straight away with one. */
export function PeopleSheet({ recap, frame }: SheetProps) {
    const people = recap.people ?? []
    const quiz = isQuiz(recap)
    const [guess, setGuess] = useState<string | null>(null)
    const [revealed, setRevealed] = useState(!quiz)
    const [timerStopped, setTimerStopped] = useState(false)
    const listRef = useRef<HTMLDivElement>(null)
    const titleRef = useRef<HTMLHeadingElement>(null)
    const copyRef = useRef<HTMLDivElement>(null)
    const figureRef = useRef<HTMLDivElement>(null)
    // The answer's text is a different height, so the text and the card glide to their new places.
    const rememberPlaces = useGlide(copyRef, figureRef, revealed)
    const focusTitle = useRef(false)
    const state = revealed ? "answer" : "ask"
    const setQuizAnswered = useSetAtom(quizAnsweredAtom)

    useEffect(() => { setQuizAnswered(revealed) }, [revealed, setQuizAnswered])

    useEffect(() => {
        if (!revealed || !focusTitle.current) return
        focusTitle.current = false
        titleRef.current?.focus({ preventScroll: true })
    }, [revealed])

    const reveal = (user: string | null) => {
        if (revealed) return
        if (user && frame === "phone") hapticThud()
        focusTitle.current = !!listRef.current?.contains(document.activeElement)
        rememberPlaces()
        setGuess(user)
        setRevealed(true)
    }
    // A keyboard user gets as long as they need: the bar stops for good.
    const stopTimerForKeyboard = (event: FocusEvent<HTMLDivElement>) => {
        if (!revealed && event.target.matches("button.row:focus-visible")) setTimerStopped(true)
    }
    const revealWhenTimeIsUp = (event: TransitionEvent<HTMLElement>) => {
        if (event.target === event.currentTarget && ["transform", "opacity"].includes(event.propertyName)) reveal(null)
    }

    const top = people[0]
    const message = useMessageToPerson(listRef, people, recap.year)
    return (
        <>
            <PeopleCopy
                state={state}
                top={top}
                guessed={people.find(({ user }) => user === guess)}
                single={!quiz}
                titleRef={titleRef}
                copyRef={copyRef}
            />
            <div ref={figureRef} className="figure">
                <div
                    ref={listRef}
                    className="card list"
                    data-in="rise"
                    data-state={state}
                    style={{ "--d": "420ms" } as CSSProperties}
                    onFocus={stopTimerForKeyboard}
                >
                    {quizRows(people).map((row, position) => (
                        <PersonRow
                            key={row.person.user}
                            row={row}
                            position={position}
                            revealed={revealed}
                            guess={guess}
                            share={row.person.count / top.count}
                            onPick={reveal}
                            onMessage={message.to}
                        />
                    ))}
                    {quiz && <div className="timer" hidden={timerStopped}><i onTransitionEnd={revealWhenTimeIsUp} /></div>}
                </div>
                {quiz && !revealed && (
                    <p className="figure-note" data-in="fade" style={{ "--d": "1200ms" } as CSSProperties}>
                        {timerStopped ? _("Pick who you messaged most.") : _("Pick who you messaged most, or wait for the answer.")}
                    </p>
                )}
                {revealed && <p className="figure-note send">{_("Pick someone to send them this slide.")}</p>}
            </div>
            <MessagePersonDialog {...message.dialog} />
            {/* A sibling of the figure, whose children are sized to full width. */}
            {quiz && <p className="sr-only" role="status">{revealed && guess === null && _("Time's up. It's {0}.", [firstName(top)])}</p>}
        </>
    )
}

type PeopleCopyProps = {
    state: "ask" | "answer"
    top: RecapPerson
    guessed?: RecapPerson
    single: boolean
    titleRef: Ref<HTMLHeadingElement>
    copyRef: Ref<HTMLDivElement>
}

/** The question and the answer share each line's place; only the current one reaches a screen reader. */
function PeopleCopy({ state, top, guessed, single, titleRef, copyRef }: PeopleCopyProps) {
    const asking = state === "ask"
    return (
        <div ref={copyRef} className="copy" data-state={state}>
            <div className="swap" data-in="blur">
                <p className="lead ask" aria-hidden={!asking}>{_("A quick question")}</p>
                <p className="lead ans" aria-hidden={asking}><AnswerLead top={top} guessed={guessed} single={single} /></p>
            </div>
            <div className="swap" data-in="blur" style={{ "--d": "140ms" } as CSSProperties}>
                <h2 className="title ask" aria-hidden={!asking}>{_("Who's your work bestie?")}</h2>
                <h2 ref={titleRef} className="title xl ans" tabIndex={-1} aria-hidden={asking}>{_("It's {0}.", [firstName(top)])}</h2>
            </div>
            <p className="note ans" data-in="fade" aria-hidden={asking}>
                <AnswerNote top={top} guessed={guessed} />
            </p>
        </div>
    )
}

function AnswerLead({ top, guessed, single }: { top: RecapPerson; guessed?: RecapPerson; single: boolean }) {
    if (single) return _("Your work bestie")
    if (!guessed) return _("Time's up.")
    if (guessed.user === top.user) return _("You called it.")
    return _("You guessed {0}.", [firstName(guessed)])
}

/** The count with the top person; a wrong guess adds a sentence with the guessed person's count. */
function AnswerNote({ top, guessed }: { top: RecapPerson; guessed?: RecapPerson }) {
    const name = firstName(top)
    const exchanged = top.count === 1
        ? _("You and {0} exchanged 1 message this year.", [name])
        : _("You and {0} exchanged {1} messages this year.", [name, formatNumber(top.count)])
    if (!guessed || guessed.user === top.user) return exchanged
    return `${exchanged} ${_("With {0}, it was {1}.", [firstName(guessed), formatNumber(guessed.count)])}`
}

/** The message popup for the people slide. The slide's picture is drawn once, the first time it is needed. */
function useMessageToPerson(listRef: RefObject<HTMLDivElement | null>, people: RecapPerson[], year: number) {
    const [person, setPerson] = useState<RecapPerson | null>(null)
    const [open, setOpen] = useState(false)
    const [picture, setPicture] = useState<Promise<Blob> | null>(null)
    const to = (next: RecapPerson) => {
        if (!listRef.current) return
        setPicture((drawn) => drawn ?? drawPeopleImage(listRef.current!, people, year))
        setPerson(next)
        setOpen(true)
    }
    const text = person ? lineFor(person, person.user === people[0].user, year) : ""
    return { to, dialog: { open, person, text, picture, onClose: () => setOpen(false) } }
}

/** The line the message starts with: who Raven named, then the count. */
function lineFor(person: RecapPerson, isTop: boolean, year: number): string {
    const opening = isTop
        ? _("Raven says you're my work bestie of {0}.", [String(year)])
        : _("You're one of my work besties of {0}.", [String(year)])
    const exchanged = person.count === 1
        ? _("We exchanged 1 message this year.")
        : _("We exchanged {0} messages this year.", [formatNumber(person.count)])
    return `${opening} ${exchanged}`
}

type PersonRowProps = {
    row: QuizRow
    position: number
    revealed: boolean
    guess: string | null
    share: number
    onPick: (user: string) => void
    onMessage: (person: RecapPerson) => void
}

/** Rows keep their quiz order in the DOM; the reveal moves each one by its shift in rows. */
function PersonRow({ row: { person, rank, shift }, position, revealed, guess, share, onPick, onMessage }: PersonRowProps) {
    const guessed = person.user === guess
    const className = ["row", rank === 0 && revealed && "top", guessed && rank > 0 && "guess"].filter(Boolean).join(" ")
    const style = { "--k": revealed ? rank : position, "--shift": shift, "--share": share } as CSSProperties
    // A row is the guess before the answer, and a message to that person after it. The node stays, so its transitions run.
    return (
        <button type="button" className={className} style={style} onClick={() => (revealed ? onMessage(person) : onPick(person.user))}>
            <PersonRowContent person={person} rank={rank} revealed={revealed} guessed={guessed} />
        </button>
    )
}

type PersonRowContentProps = { person: RecapPerson; rank: number; revealed: boolean; guessed: boolean }

function PersonRowContent({ person, rank, revealed, guessed }: PersonRowContentProps) {
    return (
        <>
            <i className="fill" />
            <span className="rank">{revealed && rank + 1}</span>
            <RecapAvatar user={avatarUser(person)} />
            <span className="who">
                <span className="name"><span className="pan">{person.full_name}</span></span>
                {revealed && guessed && <span className="sub">{_("Your guess")}{rank === 0 && <Check strokeWidth={2.4} aria-hidden="true" />}</span>}
            </span>
            <span className="count">{revealed && formatNumber(person.count)}</span>
        </>
    )
}

/** The app's avatar without its status dot, as decoration beside a name; `.av` sizes it. */
export function RecapAvatar({ user }: { user: UserData }) {
    return (
        <span className="av" aria-hidden="true">
            <UserAvatar user={user} className="recap-avatar" avatarClassName="recap-avatar-image" showStatusIndicator={false} showBotIndicator={false} />
        </span>
    )
}

/** The shape `UserAvatar` takes, for a recap person. */
export function avatarUser(person: Pick<RecapPerson, "user" | "full_name" | "image">): UserData {
    return { name: person.user, full_name: person.full_name, user_image: person.image ?? undefined, type: "User", enabled: 1 }
}
