import { afterEach, describe, expect, it, vi } from "vitest"
import { canShareFiles, getAbsoluteFileURL, shareBlob } from "./file"

const shareBlobNative = vi.fn()
vi.mock("../native/share", () => ({ shareBlobNative: (...args: unknown[]) => shareBlobNative(...args) }))

const ORIGIN = "https://raven.test"

describe("getAbsoluteFileURL", () => {
    it("makes a relative path absolute", () => {
        expect(getAbsoluteFileURL("/files/report.pdf", ORIGIN)).toBe("https://raven.test/files/report.pdf")
    })

    it("strips the fid access token", () => {
        expect(getAbsoluteFileURL("/private/files/report.pdf?fid=abc123", ORIGIN)).toBe(
            "https://raven.test/private/files/report.pdf",
        )
    })

    it("leaves an already-absolute URL alone", () => {
        expect(getAbsoluteFileURL("https://cdn.example.com/a.pdf", ORIGIN)).toBe("https://cdn.example.com/a.pdf")
    })

    it("resolves a protocol-relative URL against the origin's protocol", () => {
        expect(getAbsoluteFileURL("//cdn.example.com/a.pdf", ORIGIN)).toBe("https://cdn.example.com/a.pdf")
    })

    it("keeps the query of a download link", () => {
        const link = "/api/method/download_file?file_url=/private/files/HB7AW64I_54957.jpg&file_name=54957.jpg"
        expect(getAbsoluteFileURL(link, ORIGIN)).toBe(`https://raven.test${link}`)
    })

    it("strips only the fid when there is more in the query", () => {
        expect(getAbsoluteFileURL("/private/files/report.pdf?fid=abc123&v=2", ORIGIN)).toBe(
            "https://raven.test/private/files/report.pdf?v=2",
        )
    })

    it("encodes spaces in the filename", () => {
        expect(getAbsoluteFileURL("/files/my report.pdf", ORIGIN)).toBe("https://raven.test/files/my%20report.pdf")
    })
})

describe("shareBlob", () => {
    const blob = new Blob(["png"], { type: "image/png" })
    const click = vi.fn()

    /** A browser whose share sheet takes files when `share` is given, and an anchor to catch the download. */
    function browser(share?: () => Promise<void>) {
        vi.stubGlobal("navigator", share ? { canShare: () => true, share } : {})
        vi.stubGlobal("document", { createElement: () => ({ click }) })
    }

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
        vi.clearAllMocks()
    })

    it("hands the file to the app's share sheet in the app, a dismissed sheet included", async () => {
        vi.stubEnv("VITE_NATIVE", "1")
        expect(canShareFiles()).toBe(true)
        shareBlobNative.mockResolvedValueOnce("cancelled").mockResolvedValueOnce("failed")
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("shared")
        expect(shareBlobNative).toHaveBeenCalledWith(blob, "raven-recap-2026.png")
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("failed")
    })

    it("opens the browser's share sheet with the file, and counts a dismissed sheet as shared", async () => {
        const share = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new DOMException("", "AbortError"))
        browser(share)
        expect(canShareFiles()).toBe(true)
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("shared")
        expect(share.mock.calls[0][0].files[0].name).toBe("raven-recap-2026.png")
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("shared")
        expect(click).not.toHaveBeenCalled()
    })

    it("downloads when the sheet could not open", async () => {
        browser(vi.fn().mockRejectedValue(new DOMException("", "NotAllowedError")))
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("downloaded")
        expect(click).toHaveBeenCalledOnce()
    })

    it("downloads where the browser shares no files", async () => {
        browser()
        expect(canShareFiles()).toBe(false)
        expect(await shareBlob(blob, "raven-recap-2026.png")).toBe("downloaded")
        expect(click).toHaveBeenCalledOnce()
    })
})
