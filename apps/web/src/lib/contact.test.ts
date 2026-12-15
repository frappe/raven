import { afterEach, describe, expect, it, vi } from "vitest"
import { contactHref, contactInitials, contactLabel, contactLabelKind, parseContactJson } from "./contact"

const payload = {
    name: "Priya Sharma",
    phones: [{ value: "+91 98200 41234", label: "Mobile" }],
    emails: [{ value: "priya@northwind.co", label: "Work" }],
}

describe("parseContactJson", () => {
    it("reads objects and JSON strings", () => {
        expect(parseContactJson(payload)).toEqual(payload)
        expect(parseContactJson(JSON.stringify(payload))).toEqual(payload)
    })

    it("rejects junk and a payload without a phone or email", () => {
        for (const junk of [null, "x", "{", [], {}, { name: "Priya" }, { name: "Priya", phones: [] }, { name: 5, phones: [{ value: "1" }] }])
            expect(parseContactJson(junk)).toBeNull()
    })

    it("drops entries without a string value", () => {
        expect(
            parseContactJson({ name: "Priya", phones: [{ value: 7 }, { value: "1" }, null], emails: ["x", { value: "a@b.co" }] })
        ).toEqual({ name: "Priya", phones: [{ value: "1" }], emails: [{ value: "a@b.co" }] })
    })

    it("reads a payload missing one list", () => {
        expect(parseContactJson({ name: "Priya", phones: [{ value: "1" }] })).toEqual({
            name: "Priya",
            phones: [{ value: "1" }],
            emails: [],
        })
    })
})

describe("contactInitials", () => {
    it("uses the first and last word", () => {
        expect(contactInitials("Priya Sharma")).toBe("PS")
        expect(contactInitials("priya")).toBe("P")
    })

    it("returns nothing for a blank name", () => {
        expect(contactInitials("  ")).toBe("")
    })

    it("handles non-Latin names", () => {
        expect(contactInitials("Ελένη Παπαδοπούλου")).toBe("ΕΠ")
    })
})

describe("contactHref", () => {
    it("dials only phone characters", () => {
        expect(contactHref("phone", "+91 98200-41234")).toBe("tel:+919820041234")
        expect(contactHref("phone", "javascript:alert(1)")).toBe("tel:1")
    })

    it("encodes an email so it can't add headers or a body", () => {
        expect(contactHref("email", "a@b.co")).toBe("mailto:a%40b.co")
        expect(contactHref("email", "a@b.co?cc=x@evil.test&body=hi")).toBe("mailto:a%40b.co%3Fcc%3Dx%40evil.test%26body%3Dhi")
    })
})

describe("contactLabel", () => {
    afterEach(() => vi.unstubAllGlobals())

    it("translates a known label and keeps any other as written", () => {
        vi.stubGlobal("window", { frappe: { _messages: { Mobile: "Mobil" } } })
        expect(contactLabel("Mobile")).toBe("Mobil")
        expect(contactLabel("Assistant")).toBe("Assistant")
        expect(contactLabel()).toBeUndefined()
    })
})

describe("contactLabelKind", () => {
    it("reads common words in any case", () => {
        expect(contactLabelKind("Work")).toBe("work")
        expect(contactLabelKind("head office")).toBe("work")
        expect(contactLabelKind("iPhone")).toBe("mobile")
        expect(contactLabelKind("HOME")).toBe("home")
    })

    it("calls a work fax a fax", () => {
        expect(contactLabelKind("Work fax")).toBe("fax")
    })

    it("has no guess for other labels", () => {
        expect(contactLabelKind("Assistant")).toBeUndefined()
        expect(contactLabelKind("Homework")).toBeUndefined()
        expect(contactLabelKind()).toBeUndefined()
    })
})
