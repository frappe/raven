import _ from "@lib/translate"

const pad = (value: number) => value.toString().padStart(2, "0")

/** A running clock: 0:07, 12:05, 1:02:05. */
export const formatElapsed = (totalSeconds: number): string => {
    const seconds = Math.max(0, Math.floor(totalSeconds))
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor(seconds / 60) % 60
    return hours
        ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
        : `${minutes}:${pad(seconds % 60)}`
}

const formatDuration = (seconds: number): string => {
    if (seconds < 60) return _("under a minute")
    const minutes = Math.round(seconds / 60)
    if (minutes < 60) return _("{0} min", [String(minutes)])
    return minutes % 60
        ? _("{0} hr {1} min", [String(Math.floor(minutes / 60)), String(minutes % 60)])
        : _("{0} hr", [String(minutes / 60)])
}

/** The timeline line of a finished call, for example "Call ended, 12 min, 4 people." */
export const callEndedLabel = (seconds: number, people: number): string => {
    const duration = formatDuration(seconds)
    return people === 1
        ? _("Call ended, {0}, 1 person.", [duration])
        : _("Call ended, {0}, {1} people.", [duration, String(people)])
}
