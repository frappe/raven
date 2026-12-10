import { toast } from "sonner"
import { showDownloadToast } from "@components/common/DownloadToast"
import { nativePlatform } from "./platform"
import { ravenShell } from "./shell"
import { cancelDownload, downloadToCache, cachePath } from "./download"

// Android goes through RavenShell.share: our own chooser, which excludes Raven and tracks no result.
const shareSheet = async (options: { title: string; uri: string }) => {
    if (nativePlatform() === "android") return (await ravenShell()).plugin.share(options)
    const { Share } = await import("@capacitor/share")
    await Share.share({ title: options.title, files: [options.uri] })
}

// Downloaded natively, then handed to the share sheet from the cache.
export const shareFileNative = async (absoluteUrl: string, fileName: string, { api = false } = {}): Promise<"shared" | "cancelled" | "failed"> => {
    const id = crypto.randomUUID()
    const show = (percent?: number) => showDownloadToast(id, fileName, percent, () => { cancelDownload(id) })
    show()
    try {
        const uri = await downloadToCache(absoluteUrl, id, (fraction) => show(Math.round(fraction * 100)), api ? { fileName } : undefined)
        toast.dismiss(id)
        await shareSheet({ title: fileName, uri })
        return "shared"
    } catch (e) {
        toast.dismiss(id)
        return wasCancelled(e) ? "cancelled" : "failed"
    }
}

// Already in memory, so it is written to the cache with no download toast; logout clears the folder.
export const shareBlobNative = async (blob: Blob, fileName: string): Promise<"shared" | "cancelled" | "failed"> => {
    try {
        const { Filesystem, Directory } = await import("@capacitor/filesystem")
        const data = await base64(blob)
        const { uri } = await Filesystem.writeFile({ path: cachePath(fileName), data, directory: Directory.Cache, recursive: true })
        await shareSheet({ title: fileName, uri })
        return "shared"
    } catch (e) {
        return wasCancelled(e) ? "cancelled" : "failed"
    }
}

const wasCancelled = (e: unknown) => /cancel/i.test(String((e as Error)?.message ?? e))

/** The blob's bytes as base64, the form Filesystem writes as binary. */
const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
})
