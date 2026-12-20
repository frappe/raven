import { BEAT_SECONDS, LEAD_SECONDS, LOOP_SECONDS, loopPlace, nextBeat } from "./beats"
import { hasOpening, sectionUrl, type SectionId } from "./sections"

type LoadSection = (context: BaseAudioContext, section: SectionId) => Promise<AudioBuffer>
/** A section's looping source; `full` is the context time it reaches full level. */
type Voice = { section: SectionId; source: AudioBufferSourceNode; gain: GainNode; full: number }
type AudioSessionNavigator = Navigator & { audioSession?: { type: string } }

const FADE_SECONDS = BEAT_SECONDS
/** How long the section before lasts into one that starts from its top. */
const CUT_SECONDS = BEAT_SECONDS / 4
const START_WAIT_MS = 1500
const START_RETRY_MS = 300
/** How far ahead of the clock a section is set to start, so it starts exactly then. */
const START_AHEAD_SECONDS = 0.05

async function fetchSection(context: BaseAudioContext, section: SectionId): Promise<AudioBuffer> {
    const response = await fetch(sectionUrl(section))
    return context.decodeAudioData(await response.arrayBuffer())
}

/** On iOS the "playback" session keeps sound independent of the ringer switch; "auto" is the browser's own choice. */
function setAudioSession(type: "playback" | "auto") {
    const session = (navigator as AudioSessionNavigator).audioSession
    if (session) session.type = type
}

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

/** The recap's music: one looping section at a time. A section is crossfaded in at the place in the loop the last one had reached, or starts from its top on the beat when it has an opening. */
export class RecapMusic {
    private context: AudioContext
    private createContext: () => AudioContext
    private load: LoadSection
    private stopped = false
    private buffers = new Map<SectionId, Promise<AudioBuffer>>()
    private wanted?: SectionId
    private sounding?: Voice
    /** The context time the loop last began from its top. */
    private origin = 0

    constructor(createContext: () => AudioContext = () => new AudioContext(), load: LoadSection = fetchSection) {
        this.createContext = createContext
        this.context = createContext()
        this.load = load
    }

    /** Call before the first `show`. Resolves false when the browser will not let sound start. */
    async start(): Promise<boolean> {
        setAudioSession("playback")
        let waiting = true
        const deadline = wait(START_WAIT_MS).then(() => { waiting = false })
        while (waiting && !this.stopped) {
            // A context closed while it waits to start rejects the resume.
            await Promise.race([this.context.resume().catch(() => { }), deadline])
            if (this.context.state === "running") return true
            await Promise.race([wait(START_RETRY_MS), deadline])
            if (waiting && !this.stopped) this.renewContext()
        }
        return false
    }

    /** iOS refuses the audio device for a moment after the app comes back to the front, and a context it refused stays silent. */
    private renewContext() {
        void this.context.close()
        this.context = this.createContext()
    }

    /** Plays `section` and has `upcoming` ready. Rejects when `section` cannot be loaded and is still the one wanted. */
    async show(section: SectionId, upcoming?: SectionId): Promise<void> {
        this.wanted = section
        this.keepOnly(section, upcoming)
        const loading = this.loaded(section)
        // A failed load of the upcoming section is tried again when it is shown.
        if (upcoming) this.loaded(upcoming).catch(() => { })
        const buffer = await loading.catch((error) => {
            if (this.wanted === section) throw error
        })
        if (buffer && this.wanted === section) this.change(section, buffer)
    }

    /** Whether a section is sounding or about to. */
    get playing(): boolean {
        return !!this.sounding
    }

    /** Stops the music and closes the context; a section that loads later starts nothing. */
    stop() {
        this.stopped = true
        this.wanted = undefined
        this.sounding?.source.stop()
        this.sounding = undefined
        void this.context.close()
        setAudioSession("auto")
    }

    private keepOnly(section: SectionId, upcoming?: SectionId) {
        for (const cached of this.buffers.keys()) {
            if (cached !== section && cached !== upcoming) this.buffers.delete(cached)
        }
    }

    /** The section's audio, loading it when it is not held. */
    private loaded(section: SectionId): Promise<AudioBuffer> {
        const cached = this.buffers.get(section)
        if (cached) return cached
        const loading = this.load(this.context, section)
        this.buffers.set(section, loading)
        loading.catch(() => this.buffers.delete(section))
        return loading
    }

    /** The first section starts the loop, one with an opening starts it over on the next beat, and any other joins it in place. */
    private change(section: SectionId, buffer: AudioBuffer) {
        const leaving = this.sounding
        if (leaving?.section === section) return
        const now = this.context.currentTime
        if (!leaving) return this.startOver(section, buffer, now + START_AHEAD_SECONDS)
        if (!hasOpening(section)) return this.join(section, buffer, leaving, now)
        const at = nextBeat(now + START_AHEAD_SECONDS, this.origin)
        this.startOver(section, buffer, at)
        this.fadeOut(leaving, now, at - now + CUT_SECONDS)
    }

    /** Starts `section` from its top at `at`, which the loop then counts from. */
    private startOver(section: SectionId, buffer: AudioBuffer, at: number) {
        this.origin = at
        this.sounding = this.voice(section, buffer, at, 0)
    }

    /** Crossfades `section` in at the place in the loop the music has reached. */
    private join(section: SectionId, buffer: AudioBuffer, leaving: Voice, now: number) {
        const at = now + START_AHEAD_SECONDS
        const voice = this.voice(section, buffer, at, loopPlace(at, this.origin))
        voice.gain.gain.setValueAtTime(0, at)
        voice.gain.gain.linearRampToValueAtTime(1, at + FADE_SECONDS)
        voice.full = at + FADE_SECONDS
        this.sounding = voice
        this.fadeOut(leaving, now, FADE_SECONDS)
    }

    /** A source that starts at `at`, `place` seconds into the section. An opening is played once, then the loop repeats. */
    private voice(section: SectionId, buffer: AudioBuffer, at: number, place: number): Voice {
        const source = this.context.createBufferSource()
        const gain = this.context.createGain()
        const loopStart = LEAD_SECONDS + (hasOpening(section) ? LOOP_SECONDS : 0)
        source.buffer = buffer
        source.loop = true
        source.loopStart = loopStart
        source.loopEnd = loopStart + LOOP_SECONDS
        source.connect(gain)
        gain.connect(this.context.destination)
        source.start(at, LEAD_SECONDS + place)
        return { section, source, gain, full: at }
    }

    /** Fades out over `seconds` from the level the voice has reached, which is short of full when it is left while still fading in. */
    private fadeOut({ source, gain, full }: Voice, now: number, seconds: number) {
        const level = Math.min(1, Math.max(0, 1 - (full - now) / FADE_SECONDS))
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(level, now)
        gain.gain.linearRampToValueAtTime(0, now + seconds)
        source.stop(now + seconds)
    }
}
