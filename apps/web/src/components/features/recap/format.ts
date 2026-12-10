/** A count in the viewer's locale. */
export function formatNumber(value: number): string {
    return value.toLocaleString()
}

/** Width of a digit and of a separator in the numeral's type, in ems, rounded up. Measure again if its font changes. */
const DIGIT_EMS = 0.64
const SEPARATOR_EMS = 0.25

/** Width of a count in the numeral's type, in ems, so a long one can shrink to its column. */
export function numeralEms(value: number): number {
    const formatted = formatNumber(value)
    const digits = formatted.match(/\d/g)?.length ?? 0
    return digits * DIGIT_EMS + (formatted.length - digits) * SEPARATOR_EMS
}

/** A short count for small spaces, in the viewer's locale: 940, 48K, 1.2M. */
export function compactNumber(value: number): string {
    return new Intl.NumberFormat(undefined, { notation: "compact" }).format(value)
}
