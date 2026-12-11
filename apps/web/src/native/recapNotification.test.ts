import { beforeEach, describe, expect, it, vi } from "vitest"

const native = vi.hoisted(() => ({ showNotification: vi.fn(async () => { }), cancelNotification: vi.fn(async () => { }), siteFetch: vi.fn() }))
vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({ showNotification: native.showNotification, cancelNotification: native.cancelNotification }) }))
vi.mock("@lib/site", () => ({ siteFetch: native.siteFetch, siteOrigin: () => "https://chat.example.com" }))
vi.mock("@lib/translate", () => ({ default: (text: string, values?: string[]) => text.replace("{0}", values?.[0] ?? "") }))

import { cancelRecapNotification, notificationTime, scheduleRecapNotification } from "./recapNotification"

const answer = (message: object) => native.siteFetch.mockResolvedValue({ ok: true, json: async () => ({ message }) })
const qualifying = { year: 2026, qualifies: true, viewed: false, opens_at: new Date(2026, 11, 25).toISOString() }

describe("notificationTime", () => {
    it("is 10:00 on Dec 25 when the recap opens at midnight", () => {
        expect(notificationTime(new Date(2026, 11, 25).toISOString(), new Date(2026, 11, 20))).toEqual(new Date(2026, 11, 25, 10))
    })

    it("is the opening time when that is later than 10:00", () => {
        expect(notificationTime(new Date(2026, 11, 25, 13).toISOString(), new Date(2026, 11, 20))).toEqual(new Date(2026, 11, 25, 13))
    })

    it("is 10:00 device time when the site's midnight falls earlier", () => {
        // Midnight at UTC+14 is before 10:00 on Dec 25 in every time zone.
        expect(notificationTime("2026-12-25T00:00:00+14:00", new Date(2026, 11, 20))).toEqual(new Date(2026, 11, 25, 10))
    })

    it("is null once the time has passed", () => {
        expect(notificationTime(new Date(2026, 11, 25).toISOString(), new Date(2026, 11, 26))).toBeNull()
    })

    it("is null at the time itself", () => {
        expect(notificationTime(new Date(2026, 11, 25).toISOString(), new Date(2026, 11, 25, 10))).toBeNull()
    })
})

describe("scheduleRecapNotification", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] })
        vi.setSystemTime(new Date(2026, 11, 3, 9))
        native.showNotification.mockClear()
        native.cancelNotification.mockClear()
        native.siteFetch.mockReset()
    })

    it("asks nothing outside December", async () => {
        vi.setSystemTime(new Date(2027, 0, 2))
        await scheduleRecapNotification()
        expect(native.siteFetch).not.toHaveBeenCalled()
        expect(native.showNotification).not.toHaveBeenCalled()
    })

    it("posts the notification for 10:00 on Dec 25 when the site will have a recap", async () => {
        answer(qualifying)
        await scheduleRecapNotification()
        expect(native.siteFetch).toHaveBeenCalledWith("/api/method/raven.api.year_recap.will_have_recap")
        expect(native.showNotification).toHaveBeenCalledTimes(1)
        expect(native.showNotification).toHaveBeenCalledWith({
            title: "Your 2026 in Raven",
            body: "Your recap is ready.",
            at: new Date(2026, 11, 25, 10).getTime(),
            tag: "recap:chat.example.com",
            data: { message_url: "https://chat.example.com/raven/recap" },
        })
    })

    it("posts nothing when the site will not have a recap", async () => {
        answer({ ...qualifying, qualifies: false })
        await scheduleRecapNotification()
        expect(native.showNotification).not.toHaveBeenCalled()
    })

    it("withdraws the notification when the recap was already viewed", async () => {
        answer({ ...qualifying, viewed: true })
        await scheduleRecapNotification()
        expect(native.showNotification).not.toHaveBeenCalled()
        expect(native.cancelNotification).toHaveBeenCalledWith({ tag: "recap:chat.example.com" })
    })

    it("resolves and posts nothing when the request fails", async () => {
        native.siteFetch.mockRejectedValue(new Error("offline"))
        await expect(scheduleRecapNotification()).resolves.toBeUndefined()
        expect(native.showNotification).not.toHaveBeenCalled()
    })

    it("resolves and posts nothing when the site answers with an error", async () => {
        native.siteFetch.mockResolvedValue({ ok: false, status: 403 })
        await expect(scheduleRecapNotification()).resolves.toBeUndefined()
        expect(native.showNotification).not.toHaveBeenCalled()
    })
})

describe("cancelRecapNotification", () => {
    it("withdraws this site's notification", async () => {
        native.cancelNotification.mockClear()
        await cancelRecapNotification()
        expect(native.cancelNotification).toHaveBeenCalledWith({ tag: "recap:chat.example.com" })
    })

    it("resolves when the shell fails", async () => {
        native.cancelNotification.mockRejectedValueOnce(new Error("no plugin"))
        await expect(cancelRecapNotification()).resolves.toBeUndefined()
    })
})
