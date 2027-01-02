const DELAYS = ["-0.9s", "-0.3s", "-0.6s", "0s", "-0.45s"]

/** Small moving bars beside whoever is speaking. They stand still with reduced motion. */
export const SpeakingBars = () => (
    <span className="flex h-4 items-center gap-0.5" aria-hidden="true">
        {DELAYS.map((delay) => (
            <span
                key={delay}
                className="h-full w-0.5 scale-y-50 rounded-full bg-surface-green-7 animate-speaking-bar"
                style={{ animationDelay: delay }}
            />
        ))}
    </span>
)
