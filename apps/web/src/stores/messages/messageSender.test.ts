import { describe, expect, it } from "vitest"
import type { Message } from "@raven/types/common/Message"
import type { OutboxMessage } from "@db"
import { buildOptimisticMessages, injectOutboxRecord } from "./messageSender"
import { channelMessagesStore } from "./store"

const record = (clientID: string): OutboxMessage =>
    ({
        client_id: clientID,
        channel_id: "ch-outbox",
        owner: "alice",
        content: "hi",
        files: [],
        creation: "2026-06-10 10:00:00.000000",
        status: "sending",
        queued_at: 0,
    }) as OutboxMessage

const CREATION = "2026-10-23 10:00:00.000000"

describe("buildOptimisticMessages", () => {
    it("builds a Voice placeholder for a file carrying voice metadata", () => {
        const voice = { duration: 7.25, waveform: [0, 50, 100] }
        const [message] = buildOptimisticMessages("ch", "batch", "me", "", [{ file_url: "/private/files/v.m4a", file_size: 10, voice }], CREATION)
        expect(message).toMatchObject({ message_type: "Voice", json: voice, file: "/private/files/v.m4a", _status: "sending" })
    })

    it("keeps a plain audio file as a File placeholder", () => {
        const [message] = buildOptimisticMessages("ch", "batch", "me", "", [{ file_url: "/private/files/a.m4a", file_size: 10 }], CREATION)
        expect(message.message_type).toBe("File")
        expect("json" in message).toBe(false)
    })
})

describe("injectOutboxRecord", () => {
    it("does not restore a send whose real message is already on screen", () => {
        const delivered = {
            name: "real",
            channel_id: "ch-outbox",
            owner: "alice",
            creation: "2026-06-10 10:00:01.000000",
            modified: "2026-06-10 10:00:01.000000",
            message_type: "Text",
            text: "hi",
            message_batch_id: "b1",
        } as Message
        channelMessagesStore.setInitialPage("ch-outbox", { messages: [delivered] })

        injectOutboxRecord(record("b1"))
        injectOutboxRecord(record("b2"))

        expect(channelMessagesStore.getState("ch-outbox").order).toEqual(["b2-text", "real"])
    })
})
