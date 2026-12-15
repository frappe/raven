import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type Ref, type TransitionEvent } from "react"
import { Check } from "lucide-react"
import { useSetAtom } from "jotai"
import _ from "@lib/translate"
import { UserAvatar } from "@components/features/message/UserAvatar"
import type { UserData } from "@db"
import { hapticThud } from "@utils/haptics"
import { formatNumber } from "../format"
import { isQuiz, quizAnsweredAtom, quizRows, type QuizRow } from "../motion/quiz"
import type { RecapPerson, SheetProps } from "../types"

/** Who the viewer messaged most: a quiz with two or more people, the answer straight away with one. */
export function PeopleSheet({ recap, frame }: SheetProps) {
    const people = recap.people ?? []
    const quiz = isQuiz(recap)
    const [guess, setGuess] = useState<string | null>(null)
    const [revealed, setRevealed] = useState(!quiz)
    const [timerStopped, setTimerStopped] = useState(false)
    const listRef = useRef<HTMLDivElement>(null)
    const titleRef = useRef<HTMLHeadingElement>(null)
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
    return (
        <>
            <PeopleCopy
                state={state}
                top={top}
                guessed={people.find(({ user }) => user === guess)}
                single={!quiz}
                titleRef={titleRef}
            />
            <div className="figure">
                <div
                    ref={listRef}
                    className="card list"
                    data-in="rise"
                    data-state={state}
                    role={revealed ? "list" : undefined}
                    style={{ "--d": "420ms" } as CSSProperties}
                    onFocus={stopTimerForKeyboard}
                >
                    {quizRows(people).map((row, position) => (
                        <PersonRow
                            key={row.person.user}
                            row={row}
                            position={position}
                            quiz={quiz}
                            revealed={revealed}
                            guess={guess}
                            share={row.person.count / top.count}
                            onPick={reveal}
                        />
                    ))}
                    {quiz && <div className="timer" hidden={timerStopped}><i onTransitionEnd={revealWhenTimeIsUp} /></div>}
                </div>
                {quiz && (
                    <p className="figure-note" data-in="fade" style={{ "--d": "1200ms" } as CSSProperties} aria-hidden={revealed}>
                        {timerStopped ? _("Pick a name.") : _("Pick a name, or wait for the answer.")}
                    </p>
                )}
            </div>
            {/* A sibling of the figure, whose children are sized to full width. */}
            {quiz && <p className="sr-only" role="status">{revealed && guess === null && _("Time's up. It was {0}.", [firstName(top)])}</p>}
        </>
    )
}

type PeopleCopyProps = {
    state: "ask" | "answer"
    top: RecapPerson
    guessed?: RecapPerson
    single: boolean
    titleRef: Ref<HTMLHeadingElement>
}

/** The question and the answer share each line's place; only the current one reaches a screen reader. */
function PeopleCopy({ state, top, guessed, single, titleRef }: PeopleCopyProps) {
    const asking = state === "ask"
    return (
        <div className="copy" data-state={state}>
            <div className="swap" data-in="blur">
                <p className="lead ask" aria-hidden={!asking}>{_("Quick question first")}</p>
                <p className="lead ans" aria-hidden={asking}><AnswerLead top={top} guessed={guessed} single={single} /></p>
            </div>
            <div className="swap end" data-in="blur" style={{ "--d": "140ms" } as CSSProperties}>
                <h2 className="title ask" aria-hidden={!asking}>{_("Who did you message the most?")}</h2>
                <h2 ref={titleRef} className="title xl ans" tabIndex={-1} aria-hidden={asking}>{_("It was {0}.", [firstName(top)])}</h2>
            </div>
            <p className="note ans" data-in="fade" aria-hidden={asking}>
                <AnswerNote top={top} guessed={guessed} />
            </p>
        </div>
    )
}

function AnswerLead({ top, guessed, single }: { top: RecapPerson; guessed?: RecapPerson; single: boolean }) {
    if (single) return _("The person you messaged most")
    if (!guessed) return _("Time's up.")
    if (guessed.user === top.user) return _("You called it.")
    return _("You guessed {0}.", [firstName(guessed)])
}

/** One translated sentence per case; a wrong guess also gets the guessed person's count. */
function AnswerNote({ top, guessed }: { top: RecapPerson; guessed?: RecapPerson }) {
    const count = formatNumber(top.count)
    if (!guessed || guessed.user === top.user) {
        return top.count === 1 ? _("1 message between you two this year.") : _("{0} messages between you two this year.", [count])
    }
    const guessedCount = formatNumber(guessed.count)
    if (top.count === 1) return _("1 message between you two this year. {0} had {1}.", [firstName(guessed), guessedCount])
    return _("{0} messages between you two this year. {1} had {2}.", [count, firstName(guessed), guessedCount])
}

type PersonRowProps = {
    row: QuizRow
    position: number
    quiz: boolean
    revealed: boolean
    guess: string | null
    share: number
    onPick: (user: string) => void
}

/** Rows keep their quiz order in the DOM; the reveal moves each one by its shift in rows. */
function PersonRow({ row: { person, rank, shift }, position, quiz, revealed, guess, share, onPick }: PersonRowProps) {
    const guessed = person.user === guess
    const className = ["row", rank === 0 && revealed && "top", guessed && rank > 0 && "guess"].filter(Boolean).join(" ")
    const style = { "--k": revealed ? rank : position, "--shift": shift, "--share": share } as CSSProperties
    const content = <PersonRowContent person={person} rank={rank} revealed={revealed} guessed={guessed} />
    if (!quiz) return <div className={className} style={style} role="listitem">{content}</div>
    // The answer keeps the same button node so its transitions run; it is not tabbable or clickable.
    return (
        <button
            type="button"
            className={className}
            style={style}
            role={revealed ? "listitem" : undefined}
            tabIndex={revealed ? -1 : undefined}
            onClick={() => onPick(person.user)}
        >
            {content}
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
                {revealed && guessed && rank > 0 && <span className="sub">{_("Your guess")}</span>}
            </span>
            <span className="count">{revealed && formatNumber(person.count)}</span>
            <span className="mark">{revealed && guessed && rank === 0 && <Check strokeWidth={2.4} aria-hidden="true" />}</span>
        </>
    )
}

export function firstName(person: RecapPerson): string {
    return person.first_name || person.full_name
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
export function avatarUser(person: RecapPerson): UserData {
    return { name: person.user, full_name: person.full_name, user_image: person.image ?? undefined, type: "User", enabled: 1 }
}
