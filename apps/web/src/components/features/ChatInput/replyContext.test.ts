import { describe, expect, it } from "vitest"
import type { Message } from "@raven/types/common/Message"
import { replyContext } from "./replyContext"

describe("replyContext", () => {
    it("is empty without a reply", () => {
        expect(replyContext(null)).toEqual({ linkedMessage: undefined, repliedMessageDetails: undefined })
    })

    it("links the message and snapshots what the reply preview shows", () => {
        const message = {
            name: "m1", text: "<p>hi</p>", content: "hi", file: "/files/a.png",
            message_type: "Text", owner: "a@example.com", creation: "2026-11-04 10:00:00.000000",
        } as unknown as Message
        const { linkedMessage, repliedMessageDetails } = replyContext(message)
        expect(linkedMessage).toBe("m1")
        expect(JSON.parse(repliedMessageDetails!)).toEqual({
            content: "hi", file: "/files/a.png", message_type: "Text", owner: "a@example.com", is_bot_message: 0, bot: null,
            creation: "2026-11-04 10:00:00.000000",
        })
    })

    it("carries the bot of a bot message, so the preview names the bot and not its owner", () => {
        const message = {
            name: "m3", content: "hi", message_type: "Text", owner: "a@example.com", is_bot_message: 1, bot: "helper-bot", creation: "c",
        } as unknown as Message
        expect(JSON.parse(replyContext(message).repliedMessageDetails!)).toMatchObject({ is_bot_message: 1, bot: "helper-bot" })
    })

    it("carries a voice note's length and waveform", () => {
        const message = {
            name: "m4", message_type: "Voice", file: "/private/files/v.m4a", json: '{"duration":7,"waveform":[1]}', owner: "a@example.com", creation: "c",
        } as unknown as Message
        expect(JSON.parse(replyContext(message).repliedMessageDetails!).json).toEqual({ duration: 7, waveform: [1] })
    })

    it("fills a missing content or file with an empty string", () => {
        const message = { name: "m2", message_type: "Poll", owner: "a@example.com", creation: "c" } as unknown as Message
        expect(JSON.parse(replyContext(message).repliedMessageDetails!)).toMatchObject({ content: "", file: "" })
    })

    it("does not carry a location's coordinates", () => {
        const message = {
            name: "m5", text: "<p>link</p>", message_type: "Location", owner: "a@example.com", creation: "c",
            json: '{"latitude":1,"longitude":2}',
        } as unknown as Message
        expect("json" in JSON.parse(replyContext(message).repliedMessageDetails!)).toBe(false)
    })
})
