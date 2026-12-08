/** A count in the viewer's locale. */
export function formatNumber(value: number): string {
    return value.toLocaleString()
}

/** A short count for small spaces, in the viewer's locale: 940, 48K, 1.2M. */
export function compactNumber(value: number): string {
    return new Intl.NumberFormat(undefined, { notation: "compact" }).format(value)
}
