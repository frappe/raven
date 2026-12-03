import { useRef, useState } from "react"
import { SearchIcon, X } from "lucide-react"
import _ from "@lib/translate"
import { useIsMobile } from "@hooks/use-mobile"
import { Input } from "@components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton } from "@components/ui/input-group"

interface SearchFieldProps {
    /** Pass to control the text (the search page keeps it in the URL); leave out to let the field keep it. */
    value?: string
    onChange: (value: string) => void
    autoFocus?: boolean
}

/**
 * The search box for the search page and the channel drawer's tabs: icon, a clear button once
 * there's text, 36px on phones and 32px on desktop. Uncontrolled, typing re-renders only the field.
 */
export const SearchField = ({ value, onChange, autoFocus }: SearchFieldProps) => {
    const [ownValue, setOwnValue] = useState("")
    const text = value ?? ownValue
    const inputRef = useRef<HTMLInputElement>(null)
    const isMobile = useIsMobile()

    const change = (next: string) => {
        setOwnValue(next)
        onChange(next)
    }

    return (
        <InputGroup className="h-9 pe-0.5 md:h-8">
            <InputGroupAddon>
                <SearchIcon className="pointer-events-none size-4 text-ink-gray-4" />
            </InputGroupAddon>
            <Input
                ref={inputRef}
                value={text}
                onChange={(e) => change(e.target.value)}
                placeholder={_("Search...")}
                autoFocus={autoFocus}
                // Phones get the composer's 16px text in a 36px box.
                className="h-full text-xl md:text-base"
            />
            {text && (
                <InputGroupAddon align="inline-end">
                    <InputGroupButton
                        variant="ghost"
                        size="icon-xs"
                        isIconButton
                        onClick={() => {
                            change("")
                            // Desktop keeps typing; a phone would reopen its keyboard.
                            if (!isMobile) inputRef.current?.focus()
                        }}
                        aria-label={_("Clear search")}
                        className="size-8 rounded-full md:size-6"
                    >
                        <X />
                    </InputGroupButton>
                </InputGroupAddon>
            )}
        </InputGroup>
    )
}
