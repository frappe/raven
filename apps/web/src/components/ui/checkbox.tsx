import * as React from "react"
import { CheckIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

import { cn } from "@lib/utils"

const checkboxClassName = (size: "sm" | "md") =>
  cn(
    "peer border data-[state=checked]:text-ink-base shrink-0 transition outline-none align-middle",
    "rounded-sm",
    "border-outline-gray-4 data-[state=checked]:bg-ink-gray-8 data-[state=checked]:border-ink-gray-8",
    // Hover state
    "hover:border-outline-gray-7 hover:shadow-checkbox-hover hover:data-[state=checked]:bg-ink-gray-7 hover:data-[state=checked]:border-ink-gray-7",
    // Active state
    "active:border-outline-gray-6 active:data-[state=checked]:bg-ink-gray-6 active:data-[state=checked]:border-ink-gray-6",
    // Focus state
    "focus-visible:border-outline-gray-8 focus-visible:focus-ring focus-visible:data-[state=checked]:bg-ink-gray-8 focus-visible:data-[state=checked]:border-ink-gray-8",
    // Disabled state
    "disabled:border-outline-gray-2 disabled:bg-surface-gray-1 disabled:cursor-not-allowed disabled:data-[state=checked]:bg-surface-gray-3 disabled:data-[state=checked]:border-surface-gray-3 disabled:text-ink-gray-4",
    // Invalid state
    "aria-invalid:border-outline-red-3",
    size === "sm" ? "size-3.5" : "size-4",
  )

function Checkbox({
  className,
  size = "md",
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & { size?: "sm" | "md" }) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxClassName(size), className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none"
      >
        <CheckIcon className={size === 'sm' ? "size-2.5" : "size-3"} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

/** The checkbox's look without the control, for a row that is itself the button. */
function CheckboxMark({ checked, size = "md", className }: { checked: boolean; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="checkbox"
      data-state={checked ? "checked" : "unchecked"}
      className={cn(checkboxClassName(size), "grid place-content-center", className)}
    >
      {checked && <CheckIcon className={size === "sm" ? "size-2.5" : "size-3"} />}
    </span>
  )
}

export { Checkbox, CheckboxMark }
