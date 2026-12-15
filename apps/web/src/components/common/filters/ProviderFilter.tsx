import { ChevronDownIcon, XIcon } from 'lucide-react';
import { CheckboxMark } from '@components/ui/checkbox';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { FILTER_DROPDOWN_WIDTH, FILTER_ITEM_STYLES, FILTER_TRIGGER_STYLES, PAGE_GUTTER } from './FilterCombobox';
import { BrandIcon } from '@components/features/message/renderers/BrandIcons';
import { useCallback, useState } from 'react';
import { cn } from '@lib/utils';
import _ from '@lib/translate';
import { formatProviderNames, providerCategories } from './providerOptions';

const MAX_NAMED_PROVIDERS = 3

interface ProviderFilterProps {
    /** Selected provider names ("YouTube", "Raven Link", …). Multi-select. */
    value: string[]
    onValueChange: (value: string[]) => void
    /** Trigger text while nothing is picked — see UserFilter's placeholder. */
    placeholder?: string
    triggerClassName?: string
    className?: string
}

/**
 * Provider picker for the Links search tab. Same shell as FileTypeFilter
 * (multi-select checkbox rows borrowing FilterCombobox's styles), with
 * category headers; the list is long, so it scrolls.
 */
export function ProviderFilter({ value, onValueChange, placeholder, triggerClassName, className }: ProviderFilterProps) {
    const selected = value
    const checkedCount = selected.length
    const [open, setOpen] = useState(false)

    const toggleProvider = useCallback((id: string) => {
        onValueChange(selected.includes(id)
            ? selected.filter((provider) => provider !== id)
            : [...selected, id])
    }, [selected, onValueChange])

    const triggerLabel = checkedCount === 0
        ? placeholder ?? _('Source')
        : checkedCount <= MAX_NAMED_PROVIDERS
            ? formatProviderNames(selected)
            : _('{0} sources', [String(checkedCount)])

    return (
        <div className={cn("flex shrink-0", className)}>
            {/* Desktop only: phones pick sources as chips in the filter sheet. */}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant="subtle"
                        size="sm"
                        className={cn(FILTER_TRIGGER_STYLES, triggerClassName)}
                    >
                        <span className={cn(
                            "min-w-0 flex-1 truncate text-start leading-snug",
                            checkedCount === 0 && "text-ink-gray-4",
                        )}>
                            {triggerLabel}
                        </span>
                        <ChevronDownIcon className="size-4 shrink-0 text-ink-gray-4" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    collisionPadding={PAGE_GUTTER}
                    onOpenAutoFocus={(event) => event.preventDefault()}
                    // Twenty-odd rows is too tall for any screen — the list scrolls.
                    className={cn("min-w-(--radix-popover-trigger-width) max-h-80 overflow-y-auto p-1 shadow-2xl", FILTER_DROPDOWN_WIDTH)}
                >
                    {providerCategories().map((category) => (
                        <div key={category.label} className='gap-0.5 flex flex-col'>
                            <div className="flex h-7 items-center px-2 text-sm-medium text-ink-gray-4">
                                {category.label}
                            </div>
                            {category.options.map((option) => {
                                const checked = selected.includes(option.id)
                                const Icon = option.icon
                                return (
                                    <button
                                        key={option.id}
                                        type="button"
                                        // Rows stay open on click — picking several providers
                                        // in one visit is the point of a multi-select.
                                        onClick={() => toggleProvider(option.id)}
                                        aria-pressed={checked}
                                        className={cn(FILTER_ITEM_STYLES, "w-full", checked && "bg-surface-gray-3 hover:bg-surface-gray-3 text-ink-gray-8")}
                                    >
                                        <CheckboxMark checked={checked} className="pointer-events-none" />
                                        {option.brand ? (
                                            <BrandIcon brand={option.brand} className="size-4 shrink-0" />
                                        ) : Icon ? (
                                            <Icon className={cn("size-4 shrink-0", checked ? "text-ink-gray-8" : "text-ink-gray-4")} />
                                        ) : null}
                                        <span className="min-w-0 flex-1 truncate text-start leading-snug">{option.label}</span>
                                    </button>
                                )
                            })}
                        </div>
                    ))}
                    {checkedCount > 0 && (
                        <>
                            <div className="-mx-1 my-1 h-px bg-outline-gray-2" />
                            <button
                                type="button"
                                onClick={() => onValueChange([])}
                                className={cn(FILTER_ITEM_STYLES, "w-full")}
                            >
                                <XIcon className="size-4 shrink-0 text-ink-gray-5" />
                                {_("Clear")}
                            </button>
                        </>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    )
}
