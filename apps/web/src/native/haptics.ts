import type { HapticKind } from "@utils/haptics"
import { nativePlatform } from "./platform"
import { ravenShell } from "./shell"

type Haptics = typeof import("@capacitor/haptics").Haptics

let selectionStarted: Promise<void> | undefined

// iOS has a selection tick softer than any impact, once a selection has started. Android's selection is a 100 ms buzz, so a short pulse stands in.
const softTap = (haptics: Haptics) =>
    nativePlatform() === "ios" ? (selectionStarted ??= haptics.selectionStart()).then(() => haptics.selectionChanged()) : haptics.vibrate({ duration: 10 })

// Fire-and-forget; the dynamic import keeps @capacitor/haptics out of web bundles.
export const nativeHapticTick = (kind: HapticKind) => {
    // Android: the shell's own effects; the plugin's Android patterns don't match iOS's meanings. It has none for soft.
    if (nativePlatform() === "android" && kind !== "soft") {
        ravenShell().then(({ plugin }) => plugin.haptic({ kind })).catch(() => { })
        return
    }
    import("@capacitor/haptics")
        .then(({ Haptics, ImpactStyle, NotificationType }) => {
            const play: Record<HapticKind, () => Promise<void>> = {
                soft: () => softTap(Haptics),
                light: () => Haptics.impact({ style: ImpactStyle.Light }),
                medium: () => Haptics.impact({ style: ImpactStyle.Medium }),
                heavy: () => Haptics.impact({ style: ImpactStyle.Heavy }),
                success: () => Haptics.notification({ type: NotificationType.Success }),
                warning: () => Haptics.notification({ type: NotificationType.Warning }),
                error: () => Haptics.notification({ type: NotificationType.Error }),
            }
            return play[kind]()
        })
        .catch(() => { })
}
