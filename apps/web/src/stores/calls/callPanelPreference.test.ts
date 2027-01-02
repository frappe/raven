import { createStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { siteStorage } from "@lib/site"
import { callPanelOpenAtom, withoutErrors } from "./callPanelPreference"

const KEY = "raven-call-panel-open"

const stubStorage = (values = new Map<string, string>()) => {
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    })
    return values
}

describe("callPanelOpenAtom", () => {
    beforeEach(() => { stubStorage() })
    afterEach(() => vi.unstubAllGlobals())

    it("starts collapsed", () => {
        expect(createStore().get(callPanelOpenAtom)).toBe(false)
    })

    it("remembers the choice", () => {
        const values = stubStorage()
        createStore().set(callPanelOpenAtom, true)
        expect(values.get(KEY)).toBe("true")
        expect(withoutErrors(siteStorage()).getItem(KEY, false)).toBe(true)
    })

    it("treats anything unexpected in storage as collapsed", () => {
        stubStorage(new Map([[KEY, "\"yes\""]]))
        expect(withoutErrors(siteStorage()).getItem(KEY, false)).toBe(false)
    })

    it("still works for this page when the browser refuses storage", () => {
        const refuse = () => { throw new Error("SecurityError") }
        vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse })
        expect(withoutErrors(siteStorage()).getItem(KEY, false)).toBe(false)
        const store = createStore()
        store.set(callPanelOpenAtom, true)
        expect(store.get(callPanelOpenAtom)).toBe(true)
    })
})
