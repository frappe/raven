import { describe, expect, it } from "vitest"
import { WAVEFORM_BARS, parseVoiceJson, waveformBars } from "./voiceNote"

describe("waveformBars", () => {
    it("returns zeros for silence and for empty input", () => {
        expect(waveformBars(new Float32Array(4800))).toEqual(new Array(WAVEFORM_BARS).fill(0))
        expect(waveformBars(new Float32Array(0))).toEqual(new Array(WAVEFORM_BARS).fill(0))
    })

    it("draws a lone sound tallest in its own bar, with a little in the bars beside it", () => {
        const samples = new Float32Array(4800)
        samples.fill(0.5, 2400, 2500)
        const bars = waveformBars(samples)
        expect(bars.slice(23, 26)).toEqual([50, 100, 50])
        expect(bars.filter((bar) => bar > 0)).toHaveLength(3)
    })

    it("measures loudness whichever way the signal swings, against the loudest bar", () => {
        const samples = new Float32Array(400)
        samples.fill(0.25, 0, 200)
        samples.fill(-0.5, 200, 400)
        expect(waveformBars(samples, 4)).toEqual([50, 63, 88, 100])
    })

    it("handles input shorter than the bar count", () => {
        expect(waveformBars(new Float32Array([0.5]), 4)).toEqual([100, 100, 100, 100])
    })
})

describe("parseVoiceJson", () => {
    it("reads objects and JSON strings", () => {
        expect(parseVoiceJson({ duration: 7.5, waveform: [0, 50, 100] })).toEqual({ duration: 7.5, waveform: [0, 50, 100] })
        expect(parseVoiceJson('{"duration":3,"waveform":[10]}')).toEqual({ duration: 3, waveform: [10] })
    })

    it("clamps, rounds, drops non-numeric bars and caps at 64", () => {
        expect(parseVoiceJson({ duration: 1, waveform: [-5, 150, 42.6, "x", null, Infinity] })).toEqual({ duration: 1, waveform: [0, 100, 43] })
        expect(parseVoiceJson({ duration: 1, waveform: new Array(500).fill(10) })?.waveform).toHaveLength(64)
    })

    it("keeps a voice note with an unusable waveform", () => {
        expect(parseVoiceJson({ duration: 2, waveform: "abc" })).toEqual({ duration: 2, waveform: [] })
        expect(parseVoiceJson({ duration: 2 })).toEqual({ duration: 2, waveform: [] })
    })

    it("rejects anything without a positive finite duration", () => {
        for (const junk of [null, undefined, "", "{", "[]", 5, {}, { duration: 0 }, { duration: -1 }, { duration: "3" }, { duration: Infinity }]) {
            expect(parseVoiceJson(junk)).toBeNull()
        }
    })
})
