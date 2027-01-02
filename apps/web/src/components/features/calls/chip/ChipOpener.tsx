import type { ComponentProps } from "react"
import _ from "@lib/translate"

/** An invisible button over the chip's faces, name and time, which stay readable on their own. */
export const ChipOpener = (props: ComponentProps<"button">) => (
    <button
        type="button"
        aria-label={_("Open the call panel")}
        title={_("Open the call panel")}
        className="absolute inset-0 z-10 cursor-pointer rounded outline-none focus-visible:focus-ring"
        {...props}
    />
)
