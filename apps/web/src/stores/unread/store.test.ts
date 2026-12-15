import { describe, expect, it } from "vitest"
import { channelUnreadStore } from "./store"

// The store is a singleton; each test uses a unique channelID to avoid shared state.
describe("channelUnreadStore.markUnread", () => {
	it("sets the count and watermark directly", () => {
		const ch = "ch-markunread-1"
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 3)
		expect(channelUnreadStore.getState(ch).count).toBe(3)
		expect(channelUnreadStore.getState(ch).lastSeen).toBe("2026-06-10 10:00:00.000000")
	})

	it("rolls the watermark BACKWARD where markRead would not", () => {
		const ch = "ch-markunread-2"
		// Caught up to a late watermark first (forward markRead).
		channelUnreadStore.markRead(ch, "2026-06-10 12:00:00.000000", true)
		expect(channelUnreadStore.getState(ch).count).toBe(0)

		// markRead with an earlier time is a no-op (forward-only) — proves the bug.
		channelUnreadStore.markRead(ch, "2026-06-10 11:00:00.000000", false)
		expect(channelUnreadStore.getState(ch).lastSeen).toBe("2026-06-10 12:00:00.000000")

		// markUnread DOES move it backward and set the count.
		channelUnreadStore.markUnread(ch, "2026-06-10 11:00:00.000000", 2)
		expect(channelUnreadStore.getState(ch).lastSeen).toBe("2026-06-10 11:00:00.000000")
		expect(channelUnreadStore.getState(ch).count).toBe(2)
	})

	it("rolls the server watermark BASELINE back with it", () => {
		const ch = "ch-markunread-baseline"
		// Channel load recorded the server's last_visit (high — user was caught up).
		channelUnreadStore.setServerWatermark(ch, "2026-06-10 12:00:00.000000")

		channelUnreadStore.markUnread(ch, "2026-06-10 11:00:00.000000", 2)

		// The read tracker seeds its don't-re-post guard from this baseline: if it
		// stayed at 12:00, re-reading up to 11:30 would post nothing and the
		// channel would stay unread on the server (badge back on refresh).
		expect(channelUnreadStore.getServerWatermark(ch)).toBe("2026-06-10 11:00:00.000000")
	})

	it("keeps a newer message when the same mark arrives twice", () => {
		const ch = "ch-markunread-twice"
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1)
		channelUnreadStore.increment(ch, "2026-06-10 11:00:00.000000")
		// The POST response and the realtime event carry the same mark; the second must not undo the increment.
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1)
		expect(channelUnreadStore.getState(ch).count).toBe(2)
	})

	it("ignores a late copy of a mark after the channel was read", () => {
		const ch = "ch-markunread-late"
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1, "mark-1")
		// The user opens the channel and reads it.
		channelUnreadStore.releaseRead(ch)
		channelUnreadStore.markRead(ch, "2026-06-10 11:00:00.000000", true)
		// The other copy of the same mark (reply or event) arrives late.
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1, "mark-1")
		expect(channelUnreadStore.getState(ch).count).toBe(0)
		expect(channelUnreadStore.isReadHeld(ch)).toBe(false)
	})

	it("applies a new mark at the same message", () => {
		const ch = "ch-markunread-again"
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1, "mark-1")
		channelUnreadStore.releaseRead(ch)
		channelUnreadStore.markRead(ch, "2026-06-10 11:00:00.000000", true)
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1, "mark-2")
		expect(channelUnreadStore.getState(ch).count).toBe(1)
	})

	it("notifies that channel's subscribers", () => {
		const ch = "ch-markunread-3"
		let calls = 0
		const unsub = channelUnreadStore.subscribe(ch, () => calls++)
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 1)
		expect(calls).toBe(1)
		unsub()
	})
})

describe("channelUnreadStore read hold", () => {
	it("keeps the server count for the open channel while held", () => {
		const ch = "ch-hold-reconcile"
		channelUnreadStore.setActiveReadChannel(ch)
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 2)
		channelUnreadStore.reconcile(new Map([[ch, 2]]))
		expect(channelUnreadStore.getState(ch).count).toBe(2)
		channelUnreadStore.setActiveReadChannel(null)
	})

	it("counts new messages in the open channel while held", () => {
		const ch = "ch-hold-2"
		channelUnreadStore.setActiveReadChannel(ch)
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 2)
		channelUnreadStore.increment(ch, "2026-06-10 11:00:00.000000")
		expect(channelUnreadStore.getState(ch).count).toBe(3)
		channelUnreadStore.setActiveReadChannel(null)
	})

	it("treats the open channel as read again once released", () => {
		const ch = "ch-hold-4"
		channelUnreadStore.setActiveReadChannel(ch)
		channelUnreadStore.markUnread(ch, "2026-06-10 10:00:00.000000", 2)
		channelUnreadStore.releaseRead(ch)
		channelUnreadStore.increment(ch, "2026-06-10 11:00:00.000000")
		expect(channelUnreadStore.isReadHeld(ch)).toBe(false)
		expect(channelUnreadStore.getState(ch).count).toBe(2)
		channelUnreadStore.setActiveReadChannel(null)
	})
})
