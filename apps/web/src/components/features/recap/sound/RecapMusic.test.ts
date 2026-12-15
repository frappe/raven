import { afterEach, describe, expect, it, vi } from "vitest"
import { BEAT_SECONDS, LEAD_SECONDS, LOOP_SECONDS } from "./beats"
import { RecapMusic } from "./RecapMusic"
import type { SectionId } from "./sections"

const START_WAIT_MS = 1500
const START_RETRY_MS = 300
/** How far ahead of the clock a section is set to start. */
const AHEAD = 0.05

type FakeBuffer = { section: SectionId }

function fakeSource() {
    return { buffer: null as FakeBuffer | null, loop: false, loopStart: 0, loopEnd: 0, start: vi.fn(), stop: vi.fn(), connect: vi.fn() }
}

function fakeGain() {
    return { connect: vi.fn(), gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() } }
}

/** As much of an AudioContext as the music uses; a test moves `currentTime` itself. */
function fakeContext() {
    const sources: ReturnType<typeof fakeSource>[] = []
    const gains: ReturnType<typeof fakeGain>[] = []
    const context = {
        currentTime: 0,
        state: "suspended",
        destination: {},
        resume: vi.fn(async () => { context.state = "running" }),
        close: vi.fn(async () => { context.state = "closed" }),
        createBufferSource: () => sources[sources.push(fakeSource()) - 1],
        createGain: () => gains[gains.push(fakeGain()) - 1],
    }
    return { context, sources, gains }
}

/** A music on a fake context whose sections load at once, unless `load` says otherwise. */
function setup(load = async (section: SectionId): Promise<FakeBuffer> => ({ section })) {
    const fake = fakeContext()
    const loadSection = vi.fn((_context: BaseAudioContext, section: SectionId) => load(section) as unknown as Promise<AudioBuffer>)
    const music = new RecapMusic(() => fake.context as unknown as AudioContext, loadSection)
    return { ...fake, music, loadSection }
}

/** Sections that load when the test says so. */
function heldLoads() {
    const held = new Map<SectionId, { resolve: (buffer: FakeBuffer) => void; reject: (error: Error) => void }>()
    const load = (section: SectionId) => new Promise<FakeBuffer>((resolve, reject) => held.set(section, { resolve, reject }))
    return { load, arrive: (section: SectionId) => held.get(section)?.resolve({ section }), fail: (section: SectionId) => held.get(section)?.reject(new Error("offline")) }
}

const loaded = (loadSection: { mock: { calls: unknown[][] } }) => loadSection.mock.calls.map(([, section]) => section)

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe("RecapMusic.start", () => {
    it("asks iOS for the playback session and reports a running context", async () => {
        const audioSession = { type: "auto" }
        vi.stubGlobal("navigator", { audioSession })
        const { music } = setup()
        expect(await music.start()).toBe(true)
        expect(audioSession.type).toBe("playback")
    })

    it("reports false when the browser leaves the context waiting", async () => {
        vi.useFakeTimers()
        vi.stubGlobal("navigator", {})
        const { music, context } = setup()
        context.resume.mockReturnValue(new Promise(() => { }))
        const started = music.start()
        await vi.advanceTimersByTimeAsync(START_WAIT_MS)
        expect(await started).toBe(false)
    })

    it("tries a new context when the first is refused at once", async () => {
        vi.useFakeTimers()
        vi.stubGlobal("navigator", {})
        const refused = fakeContext()
        refused.context.resume.mockRejectedValue(new Error("Failed to start the audio device"))
        const allowed = fakeContext()
        const contexts = [refused.context, allowed.context]
        const music = new RecapMusic(() => contexts.shift() as unknown as AudioContext, async () => ({ section: "cover" }) as unknown as AudioBuffer)
        const started = music.start()
        await vi.advanceTimersByTimeAsync(START_RETRY_MS)
        expect(await started).toBe(true)
        expect(refused.context.close).toHaveBeenCalledTimes(1)
        await music.show("cover")
        expect(allowed.sources).toHaveLength(1)
    })

    it("reports false when every context is refused", async () => {
        vi.useFakeTimers()
        vi.stubGlobal("navigator", {})
        const { music, context } = setup()
        context.resume.mockRejectedValue(new Error("Failed to start the audio device"))
        const started = music.start()
        await vi.advanceTimersByTimeAsync(START_WAIT_MS)
        expect(await started).toBe(false)
    })

    it("stops trying once it is stopped", async () => {
        vi.useFakeTimers()
        vi.stubGlobal("navigator", {})
        const { music, context } = setup()
        context.resume.mockRejectedValue(new Error("closed"))
        const started = music.start()
        music.stop()
        await vi.advanceTimersByTimeAsync(START_RETRY_MS)
        expect(await started).toBe(false)
        expect(context.resume).toHaveBeenCalledTimes(1)
    })
})

describe("RecapMusic.show", () => {
    it("loops a section between its lead and its tail", async () => {
        const { music, context, sources, gains } = setup()
        await music.show("cover")
        const [source] = sources
        expect(source.buffer).toEqual({ section: "cover" })
        expect(source.loop).toBe(true)
        expect(source.loopStart).toBe(LEAD_SECONDS)
        expect(source.loopEnd).toBe(LEAD_SECONDS + LOOP_SECONDS)
        expect(source.connect).toHaveBeenCalledWith(gains[0])
        expect(gains[0].connect).toHaveBeenCalledWith(context.destination)
    })

    it("starts the first section a moment after it is shown", async () => {
        const { music, context, sources } = setup()
        context.currentTime = 2
        await music.show("cover")
        expect(sources[0].start).toHaveBeenCalledWith(2 + AHEAD, LEAD_SECONDS)
        expect(music.playing).toBe(true)
    })

    it("brings a later section in at the same place in the loop, as the sounding one fades out", async () => {
        const { music, context, sources, gains } = setup()
        await music.show("cover")
        context.currentTime = 1
        await music.show("total")
        const at = 1 + AHEAD
        expect(sources[1].start.mock.calls[0][0]).toBeCloseTo(at, 9)
        expect(sources[1].start.mock.calls[0][1]).toBeCloseTo(LEAD_SECONDS + 1, 9)
        expect(gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0, at)
        expect(gains[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, at + BEAT_SECONDS)
        expect(gains[0].gain.setValueAtTime).toHaveBeenCalledWith(1, 1)
        expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1 + BEAT_SECONDS)
        expect(sources[0].stop).toHaveBeenCalledWith(1 + BEAT_SECONDS)
    })

    it("fades the second section, not the first, when a third follows it", async () => {
        const { music, context, sources, gains } = setup()
        await music.show("cover")
        context.currentTime = 1
        await music.show("total")
        context.currentTime = 3
        await music.show("people")
        expect(sources[2].start.mock.calls[0][1]).toBeCloseTo(LEAD_SECONDS + 3, 9)
        expect(gains[1].gain.setValueAtTime).toHaveBeenLastCalledWith(1, 3)
        expect(gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 3 + BEAT_SECONDS)
        expect(sources[1].stop).toHaveBeenCalledWith(3 + BEAT_SECONDS)
        expect(sources[0].stop).toHaveBeenCalledTimes(1)
        expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1)
    })

    it("fades a section that is left half way in from the level it has reached", async () => {
        const { music, context, sources, gains } = setup()
        await music.show("cover")
        context.currentTime = 1
        await music.show("total")
        const now = 1 + AHEAD + BEAT_SECONDS / 2
        context.currentTime = now
        await music.show("people")
        expect(gains[1].gain.cancelScheduledValues).toHaveBeenCalledWith(now)
        expect(gains[1].gain.setValueAtTime.mock.calls[1][0]).toBeCloseTo(0.5, 9)
        expect(gains[1].gain.setValueAtTime.mock.calls[1][1]).toBe(now)
        expect(sources[1].stop.mock.calls[0][0]).toBeCloseTo(now + BEAT_SECONDS, 9)
    })

    it("starts a section with an opening from its top on the next beat and cuts the sounding one there", async () => {
        const { music, context, sources, gains } = setup()
        await music.show("people")
        context.currentTime = 1
        await music.show("people-answer")
        const at = AHEAD + 2 * BEAT_SECONDS
        const [, answer] = sources
        expect(answer.start.mock.calls[0][0]).toBeCloseTo(at, 9)
        expect(answer.start.mock.calls[0][1]).toBe(LEAD_SECONDS)
        expect(answer.loopStart).toBe(LEAD_SECONDS + LOOP_SECONDS)
        expect(answer.loopEnd).toBeCloseTo(LEAD_SECONDS + 2 * LOOP_SECONDS, 9)
        expect(gains[1].gain.setValueAtTime).not.toHaveBeenCalled()
        expect(gains[0].gain.setValueAtTime).toHaveBeenCalledWith(1, 1)
        expect(gains[0].gain.linearRampToValueAtTime.mock.calls[0][1]).toBeCloseTo(at + BEAT_SECONDS / 4, 9)
        expect(sources[0].stop.mock.calls[0][0]).toBeCloseTo(at + BEAT_SECONDS / 4, 9)
    })

    it("counts the loop from the top of a section with an opening", async () => {
        const { music, context, sources } = setup()
        await music.show("people")
        context.currentTime = 1
        await music.show("people-answer")
        const top = AHEAD + 2 * BEAT_SECONDS
        context.currentTime = top + LOOP_SECONDS + 3
        await music.show("channels")
        expect(sources[2].start.mock.calls[0][1]).toBeCloseTo(LEAD_SECONDS + 3 + AHEAD, 9)
    })

    it("joins a section left before its opening has begun in step with that opening", async () => {
        const { music, context, sources } = setup()
        await music.show("updates")
        context.currentTime = 1
        await music.show("finale")
        context.currentTime = 1.2
        await music.show("updates")
        const top = AHEAD + 2 * BEAT_SECONDS
        expect(sources[2].start.mock.calls[0][1]).toBeCloseTo(LEAD_SECONDS + LOOP_SECONDS - (top - 1.2 - AHEAD), 9)
    })

    it("leaves a section that is already sounding as it is", async () => {
        const { music, context, sources } = setup()
        await music.show("cover")
        context.currentTime = 1
        await music.show("cover", "total")
        expect(sources).toHaveLength(1)
        expect(sources[0].stop).not.toHaveBeenCalled()
    })
})

describe("RecapMusic loading", () => {
    it("keeps only the section shown and the upcoming one", async () => {
        const { music, context, loadSection } = setup()
        await music.show("cover", "total")
        context.currentTime = 1
        await music.show("total", "people")
        expect(loaded(loadSection)).toEqual(["cover", "total", "people"])
        context.currentTime = 2
        await music.show("cover", "total")
        expect(loaded(loadSection)).toEqual(["cover", "total", "people", "cover"])
    })

    it("does not start a section that was left while it was loading", async () => {
        const loads = heldLoads()
        const { music, sources } = setup(loads.load)
        const cover = music.show("cover")
        const total = music.show("total")
        loads.arrive("total")
        loads.arrive("cover")
        await Promise.all([cover, total])
        expect(sources.map(({ buffer }) => buffer?.section)).toEqual(["total"])
    })

    it("rejects a section that cannot be loaded and loads it afresh next time", async () => {
        const loads = heldLoads()
        const { music, sources, loadSection } = setup(loads.load)
        const cover = music.show("cover")
        loads.fail("cover")
        await expect(cover).rejects.toThrow("offline")
        expect(music.playing).toBe(false)
        const again = music.show("cover")
        loads.arrive("cover")
        await again
        expect(loaded(loadSection)).toEqual(["cover", "cover"])
        expect(sources).toHaveLength(1)
    })

    it("does not reject for a section that was left before it failed to load", async () => {
        const loads = heldLoads()
        const { music, sources } = setup(loads.load)
        const cover = music.show("cover")
        const total = music.show("total")
        loads.fail("cover")
        await expect(cover).resolves.toBeUndefined()
        loads.arrive("total")
        await total
        expect(sources.map(({ buffer }) => buffer?.section)).toEqual(["total"])
    })

    it("keeps playing when the upcoming section cannot be loaded", async () => {
        const { music } = setup(async (section) => {
            if (section === "total") throw new Error("offline")
            return { section }
        })
        await music.show("cover", "total")
        expect(music.playing).toBe(true)
    })
})

describe("RecapMusic.stop", () => {
    it("stops the sounding section and closes the context", async () => {
        const { music, context, sources } = setup()
        await music.show("cover")
        context.currentTime = 1
        await music.show("total")
        music.stop()
        expect(sources[1].stop).toHaveBeenLastCalledWith()
        expect(context.close).toHaveBeenCalledTimes(1)
        expect(music.playing).toBe(false)
    })

    it("hands the audio session back to the browser when it stops", async () => {
        const audioSession = { type: "auto" }
        vi.stubGlobal("navigator", { audioSession })
        const { music } = setup()
        await music.start()
        music.stop()
        expect(audioSession.type).toBe("auto")
    })

    it("starts nothing when a section arrives after the stop", async () => {
        const loads = heldLoads()
        const { music, sources } = setup(loads.load)
        const cover = music.show("cover")
        music.stop()
        loads.arrive("cover")
        await cover
        expect(sources).toHaveLength(0)
    })
})
