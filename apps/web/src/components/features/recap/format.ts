/** A count in the viewer's locale. */
export function formatNumber(value: number): string {
    return value.toLocaleString()
}

const latinDigits = new Intl.NumberFormat(undefined, { numberingSystem: "latn" })

/** A count for a big numeral: the viewer's grouping, in the digits 0 to 9 that the odometer rolls and the widths below measure. */
export function formatNumeral(value: number): string {
    return latinDigits.format(value)
}

/** Width of a digit and of a separator in the numeral's type, in ems, rounded up. Measure again if its font changes. */
const DIGIT_EMS = 0.64
const SEPARATOR_EMS = 0.25

/** Width of a count in the numeral's type, in ems, so a long one can shrink to its column. */
export function numeralEms(value: number): number {
    const formatted = formatNumeral(value)
    const digits = formatted.match(/\d/g)?.length ?? 0
    return digits * DIGIT_EMS + (formatted.length - digits) * SEPARATOR_EMS
}

/** A short count for small spaces, in the viewer's locale: 940, 48K, 1.2M. */
export function compactNumber(value: number): string {
    return new Intl.NumberFormat(undefined, { notation: "compact" }).format(value)
}

/** What to call a person in a sentence. */
export function firstName(person: { first_name?: string | null; full_name: string }): string {
    return person.first_name || person.full_name
}
