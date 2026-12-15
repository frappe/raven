import type { CSSProperties } from "react"
import { formatNumeral, numeralEms } from "../format"

const DIGITS = "01234567890123456789".split("")

type OdometerCharacter = { character: string; digit: number | null; fromRight: number }

/** Digits are numbered from the right, so the last digit rolls first. */
function odometerCharacters(formatted: string): OdometerCharacter[] {
    const characters = [...formatted]
    let digitsLeft = characters.filter((character) => /\d/.test(character)).length
    return characters.map((character) => {
        if (!/\d/.test(character)) return { character, digit: null, fromRight: -1 }
        digitsLeft -= 1
        return { character, digit: Number(character), fromRight: digitsLeft }
    })
}

/** A count that rolls into place digit by digit once its sheet is live. */
function Odometer({ value }: { value: number }) {
    const formatted = formatNumeral(value)
    return (
        <span className="od" role="img" aria-label={formatted}>
            {odometerCharacters(formatted).map(({ character, digit, fromRight }, position) =>
                digit === null ? (
                    <span key={position} className="od-sep">{character}</span>
                ) : (
                    <span key={position} className="od-col">
                        <span className="od-strip" style={{ "--to": 10 + digit, "--i": fromRight } as CSSProperties}>
                            {DIGITS.map((shown, row) => <span key={row}>{shown}</span>)}
                        </span>
                    </span>
                ),
            )}
        </span>
    )
}

/** A sheet's big count: an odometer that shrinks to the copy column when the count is long. */
export function Numeral({ value }: { value: number }) {
    return (
        <div className="numeral" data-in="fade" style={{ "--d": "120ms", "--ems": numeralEms(value) } as CSSProperties}>
            <Odometer value={value} />
        </div>
    )
}
