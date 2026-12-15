import { useEffect, useState, useSyncExternalStore } from "react"
import { useLocalStorage } from "usehooks-ts"
import { RecapMusic } from "./RecapMusic"
import type { SectionId } from "./sections"

function watchVisibility(notify: () => void) {
    document.addEventListener("visibilitychange", notify)
    return () => document.removeEventListener("visibilitychange", notify)
}

function usePageHidden(): boolean {
    return useSyncExternalStore(watchVisibility, () => document.hidden)
}

/** The recap's music: off until asked for, remembered on this device, stopped while the page is hidden. */
export function useRecapSound(section: SectionId, upcoming?: SectionId) {
    const [on, setOn] = useLocalStorage("recap-sound", false)
    const hidden = usePageHidden()
    const [music, setMusic] = useState<RecapMusic | null>(null)

    // A page back in view starts afresh: iOS refuses to resume a context it suspended in the background.
    useEffect(() => {
        if (!on || hidden) return
        const starting = new RecapMusic()
        let current = true
        // A refusal means no sound here, so the button goes back to off.
        starting.start().then((started) => {
            if (!current) return
            if (started) setMusic(starting)
            else setOn(false)
        })
        return () => {
            current = false
            starting.stop()
            setMusic(null)
        }
    }, [on, hidden, setOn])

    useEffect(() => {
        // With nothing playing, the section that failed to load was the first one.
        music?.show(section, upcoming).catch(() => { if (!music.playing) setOn(false) })
    }, [music, section, upcoming, setOn])

    return { on, toggle: () => setOn(!on) }
}
