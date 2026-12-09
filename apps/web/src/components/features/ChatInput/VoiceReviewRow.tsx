import { Pause, Play } from "lucide-react"
import { Button } from "@components/ui/button"
import { formatTime } from "@components/features/message/renderers/AudioPlayer"
import { VoiceWaveform } from "@components/features/message/renderers/VoiceWaveform"
import { useIsMobile } from "@hooks/use-mobile"
import _ from "@lib/translate"
import { cn } from "@lib/utils"
import { voicePlaybackStore } from "@stores/voicePlayback/store"
import { useVoicePlayback } from "@stores/voicePlayback/useVoicePlayback"
import type { VoiceDraft } from "./useVoiceDraft"
import { DesktopTooltip } from "./DesktopTooltip"

/** A recorded clip before it goes out: play it back and scrub. Sits in the recorder's pill. */
export const VoiceReviewRow = ({ draft }: { draft: VoiceDraft }) => {
    const isMobile = useIsMobile()
    // The clip plays through the shared player (keyed by its local URL): smooth fill, one sound at a time.
    const { playing, position } = useVoicePlayback(draft.url)
    const duration = draft.voice?.duration ?? draft.seconds
    const bars = draft.voice?.waveform ?? []

    const togglePlayback = () => voicePlaybackStore.toggle(draft.url, draft.url)

    return (
        <>
            <DesktopTooltip label={playing ? _("Pause") : _("Play")}>
                <Button
                    variant="ghost"
                    size={isMobile ? "md" : "sm"}
                    isIconButton
                    type="button"
                    // Mobile: pulled to the pill's rounded start.
                    className={cn("rounded-full", isMobile && "-ms-2")}
                    aria-label={playing ? _("Pause") : _("Play")}
                    onClick={togglePlayback}
                >
                    {playing ? <Pause /> : <Play />}
                </Button>
            </DesktopTooltip>
            <VoiceWaveform
                bars={bars}
                // Desktop: the bars' own width (2px bars, 2px apart). Mobile fills the pill.
                className={isMobile ? undefined : "w-48 flex-none"}
                progress={duration > 0 ? position / duration : 0}
                label={_("Seek")}
                onSeek={(fraction) => voicePlaybackStore.seek(draft.url, fraction * duration)}
                onToggle={togglePlayback}
                onStep={(delta) => voicePlaybackStore.seekBy(draft.url, delta, duration)}
            />
            <span className="w-10 shrink-0 text-base md:text-sm tabular-nums text-ink-gray-5">
                {formatTime(playing || position > 0 ? Math.max(0, duration - position) : duration)}
            </span>
        </>
    )
}
