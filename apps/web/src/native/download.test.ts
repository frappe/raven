import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@lib/site", () => ({ siteOrigin: () => "https://a.com", siteToken: () => "t", siteUrl: (p: string) => `https://a.com${p}`, isPrivateFile: (p: string) => p.startsWith("/private/files/") }))

const download = vi.fn()
const stat = vi.fn()
vi.mock("@capacitor/core", () => ({
    Capacitor: { convertFileSrc: (uri: string) => uri.replace("file://", "https://localhost/_capacitor_file_") },
    registerPlugin: () => ({ download }),
}))
vi.mock("@capacitor/filesystem", () => ({ Filesystem: { stat }, Directory: { Cache: "CACHE" } }))

import { downloadName, fetchBlobNative } from "./download"

describe("downloadName", () => {
    it("is stable per path and safe on disk", () => {
        const name = downloadName("/private/files/a b.mp4?fid=1")
        expect(name).toBe(downloadName("/private/files/a b.mp4?fid=1"))
        expect(name).toMatch(/^media\/[0-9a-z]+\/a_b\.mp4$/)
        expect(downloadName("/private/files/other.mp4")).not.toBe(name)
        expect(downloadName("/files/..")).toMatch(/\/file$/)
        expect(downloadName("/files/.env")).toMatch(/\/env$/)
    })
    it("saves an API download under the name given, one folder per query", () => {
        const zip = (ids: string) => downloadName(`https://a.com/api/method/x.download?ids=${ids}`, "raven-files.zip")
        expect(zip("1")).toMatch(/^media\/[0-9a-z]+\/raven-files\.zip$/)
        expect(zip("1")).not.toBe(zip("2"))
        expect(downloadName("/files/a.png", "...")).toMatch(/\/a\.png$/)
    })
})

describe("fetchBlobNative", () => {
    afterEach(() => vi.unstubAllGlobals())

    const answer = (response: Partial<Response>) => {
        const fetched = vi.fn().mockResolvedValue(response)
        vi.stubGlobal("fetch", fetched)
        return fetched
    }

    it("downloads a public file without the token and reads it back through the app's file route", async () => {
        stat.mockRejectedValueOnce(new Error("missing"))
        download.mockResolvedValueOnce({ path: "/cache/media/x/a.jpg" })
        const blob = new Blob(["picture"])
        const fetched = answer({ ok: true, status: 200, blob: async () => blob })
        expect(await fetchBlobNative("/files/a.jpg")).toBe(blob)
        expect(download).toHaveBeenCalledWith(expect.objectContaining({ url: "https://a.com/files/a.jpg", headers: {} }))
        expect(fetched).toHaveBeenCalledWith("https://localhost/_capacitor_file_/cache/media/x/a.jpg")
    })
    it("reads a file already in the cache without downloading it again", async () => {
        download.mockClear()
        stat.mockResolvedValueOnce({ uri: "file:///cache/media/x/b.jpg" })
        answer({ ok: false, status: 0, blob: async () => new Blob(["picture"]) })
        expect(await fetchBlobNative("/files/b.jpg")).toBeInstanceOf(Blob)
        expect(download).not.toHaveBeenCalled()
    })
    it("is null when the cached file cannot be read", async () => {
        stat.mockResolvedValueOnce({ uri: "file:///cache/media/x/c.jpg" })
        answer({ ok: false, status: 404 })
        expect(await fetchBlobNative("/files/c.jpg")).toBeNull()
    })
})
