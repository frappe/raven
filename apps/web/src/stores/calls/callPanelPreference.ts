import { atomWithStorage } from "jotai/utils"
import { siteStorage } from "@lib/site"

type PreferenceStorage = ReturnType<typeof siteStorage<boolean>>

/** Browsers can refuse storage access. The preference then lasts until the page closes. */
export const withoutErrors = (storage: PreferenceStorage): PreferenceStorage => ({
    ...storage,
    getItem: (key, initialValue) => {
        try {
            return storage.getItem(key, initialValue) === true
        } catch {
            return initialValue
        }
    },
    setItem: (key, value) => {
        try {
            storage.setItem(key, value)
        } catch { /* see above */ }
    },
})

/** Whether the call panel is open wherever there is room for it. One preference for all channels. */
export const callPanelOpenAtom = atomWithStorage<boolean>("raven-call-panel-open", false, withoutErrors(siteStorage()), {
    getOnInit: true,
})
