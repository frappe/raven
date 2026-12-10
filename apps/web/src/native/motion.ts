import { listenNative, nativePlugin } from "./platform"

/** The phone's tilt in degrees, as deviceorientation names it. */
type Tilt = { beta: number; gamma: number }
type RavenMotionPlugin = {
    start(): Promise<void>
    stop(): Promise<void>
    addListener(event: "tilt", listener: (tilt: Tilt) => void): Promise<{ remove(): Promise<void> }>
}

const motion = nativePlugin<RavenMotionPlugin>("RavenMotion")

/** Reports the phone's tilt from the iOS app (contract: RavenMotionPlugin.swift), which needs no tap first; returns its stop. */
export function watchTilt(onTilt: (tilt: Tilt) => void): () => void {
    let watching = true
    // A reading already on its way when the watch stops is dropped.
    const unlisten = listenNative(async () => (await motion()).plugin.addListener("tilt", (tilt) => { if (watching) onTilt(tilt) }))
    const started = motion().then(({ plugin }) => plugin.start()).catch(() => { })
    return () => {
        watching = false
        unlisten()
        started.then(motion).then(({ plugin }) => plugin.stop()).catch(() => { })
    }
}
