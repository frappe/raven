import { createContext } from "react"

/** True inside a message whose sender removed its preview: its links get no hover card either. */
export const LinkPreviewsOff = createContext(false)
