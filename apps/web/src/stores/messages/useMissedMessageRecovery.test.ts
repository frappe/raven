import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Message } from "@raven/types/common/Message"
import { channelMessagesStore } from "./store"
import { CHECK_DELAY, COOLDOWN, MissedMessageRecovery } from "./useMissedMessageRecovery"

const HELD = "2026-06-10 10:00:00.000000"
const LATER = "2026-06-10 10:05:00.000000"
const LATEST = "2026-06-10 10:06:00.000000"

let channelCounter = 0

const message = (name: string, creation: string) =>
    ({ name, owner: "alice", creation, modified: creation, message_type: "Text", text: name }) as Message

/** A loaded channel whose newest message was created at HELD. */
const seedChannel = () => {
    const channelID = `recovery-${++channelCounter}`
    channelMessagesStore.setInitialPage(channelID, { messages: [message("held", HELD)] })
    return channelID
}

describe("MissedMessageRecovery", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it("recovers a channel when the pinged message never arrived", () => {
        const recover = vi.fn()
        const channelID = seedChannel()
        new MissedMessageRecovery(recover).check(channelID, LATER)
        vi.advanceTimersByTime(CHECK_DELAY)
        expect(recover).toHaveBeenCalledExactlyOnceWith(channelID)
    })

    it("does nothing when the message arrived in time", () => {
        const recover = vi.fn()
        const channelID = seedChannel()
        new MissedMessageRecovery(recover).check(channelID, LATER)
        channelMessagesStore.setInitialPage(channelID, { messages: [message("arrived", LATER)] })
        vi.advanceTimersByTime(CHECK_DELAY)
        expect(recover).not.toHaveBeenCalled()
    })

    it("checks a ping that arrived while another check was pending", () => {
        const recover = vi.fn()
        const channelID = seedChannel()
        const recovery = new MissedMessageRecovery(recover)
        recovery.check(channelID, HELD)
        recovery.check(channelID, LATEST)
        vi.advanceTimersByTime(CHECK_DELAY)
        expect(recover).not.toHaveBeenCalled()
        vi.advanceTimersByTime(CHECK_DELAY)
        expect(recover).toHaveBeenCalledExactlyOnceWith(channelID)
    })

    it("waits for the cooldown before recovering the same channel again", () => {
        const recover = vi.fn()
        const channelID = seedChannel()
        const recovery = new MissedMessageRecovery(recover)
        recovery.check(channelID, LATER)
        vi.advanceTimersByTime(CHECK_DELAY)
        recovery.check(channelID, LATER)
        vi.advanceTimersByTime(COOLDOWN - 1)
        expect(recover).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1)
        expect(recover).toHaveBeenCalledTimes(2)
    })
})
