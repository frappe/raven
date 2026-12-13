import { useEffect } from "react"
import { useLocalStorage } from "usehooks-ts"
import trackUrl from "./track.mp3"

/** The recap's track: off until asked for, remembered on this device, paused while the page is hidden. */
export function useRecapSound() {
    const [on, setOn] = useLocalStorage("recap-sound", false)

    useEffect(() => {
        if (!on) return
        const track = Object.assign(new Audio(trackUrl), { loop: true })
        const play = () => {
            if (document.hidden) return track.pause()
            // A pause interrupts a pending play. Any other refusal means no sound here, so the button goes back to off.
            track.play().catch((error: DOMException) => { if (error.name !== "AbortError") setOn(false) })
        }
        play()
        document.addEventListener("visibilitychange", play)
        return () => {
            document.removeEventListener("visibilitychange", play)
            track.pause()
        }
    }, [on, setOn])

    return { on, toggle: () => setOn(!on) }
}
