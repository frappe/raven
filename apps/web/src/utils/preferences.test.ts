import { afterEach, describe, expect, it, vi } from "vitest"
import { applyTimeFormat } from "./preferences"

afterEach(() => vi.unstubAllGlobals())

describe("applyTimeFormat", () => {
    it("updates the cached boot the installed app relaunches from, then reloads", () => {
        const data: Record<string, string> = { "raven-boot-cache": JSON.stringify({ raven_time_format: "12-hour", user: { name: "a" } }) }
        vi.stubGlobal("localStorage", { getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value } })
        const reload = vi.fn()
        vi.stubGlobal("window", { location: { reload } })

        applyTimeFormat("24-hour")

        expect(JSON.parse(data["raven-boot-cache"])).toEqual({ raven_time_format: "24-hour", user: { name: "a" } })
        expect(reload).toHaveBeenCalledOnce()
    })
})
