import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { BillingTrial } from "@frappe/cloud-sdk/api"
import { Sparkles } from "lucide-react"
import { SidebarCard, SidebarCardAction } from "./SidebarCard"
import { TrialCard } from "./TrialCard"

// Translation reads window.frappe; the node test runner has no window.
beforeEach(() => { ;(globalThis as any).window = {} })
afterEach(() => { delete (globalThis as any).window })

const trial = (fields: Partial<BillingTrial>): BillingTrial => ({ state: "Active", ends_on: "2027-01-10", days_left: 10, deletes_on: null, ...fields })
const noop = () => undefined

describe("SidebarCard", () => {
    it("leaves out the description and dismiss button when not given", () => {
        const html = renderToStaticMarkup(
            <SidebarCard theme="gray" icon={Sparkles} title="Your 2026 recap is ready">
                <SidebarCardAction theme="gray">Open</SidebarCardAction>
            </SidebarCard>,
        )
        expect(html).not.toContain('data-slot="alert-description"')
        expect(html).not.toContain("aria-label")
        expect(html).not.toContain("pe-6")
        expect(html).not.toContain('role="alert"')
    })
})

describe("TrialCard", () => {
    it("shows the dismiss button only on a dismissible trial", () => {
        const gray = renderToStaticMarkup(<TrialCard trial={trial({})} onAction={noop} onDismiss={noop} />)
        const ended = renderToStaticMarkup(<TrialCard trial={trial({ state: "Ended" })} onAction={noop} onDismiss={noop} />)
        expect(gray).toContain('aria-label="Dismiss"')
        expect(gray).toContain("pe-6")
        expect(ended).not.toContain('aria-label="Dismiss"')
    })

    it("themes the action by the trial's urgency", () => {
        const amber = renderToStaticMarkup(<TrialCard trial={trial({ days_left: 2 })} onAction={noop} />)
        const ended = renderToStaticMarkup(<TrialCard trial={trial({ state: "Ended" })} onAction={noop} />)
        expect(amber).toContain("bg-surface-amber-2")
        expect(ended).toContain('data-theme="red"')
    })
})
