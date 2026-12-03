import { useContext, useState } from 'react'
import { FrappeConfig, FrappeContext, useFrappeGetCall } from 'frappe-react-sdk'
import { toast } from 'sonner'
import { Input } from '@components/ui/input'
import { Separator } from '@components/ui/separator'
import { errorResponseToast } from '@components/ui/error-banner'
import { SettingsFormDescription, SettingsFormLabel, SettingsFormRow } from '@components/ui/settings-dialog'
import { hasRole } from '@lib/permissions'
import _ from '@lib/translate'

const MB = 1024 * 1024

const SYSTEM_SETTINGS = 'System Settings'

/**
 * Preferences row for the max file size in System Settings. The limit applies to
 * every upload on the site, not only Raven. Renders nothing for anyone but a System Manager.
 */
export const FileUploadsAdminSection = ({ withLeadingSeparator = true }: { withLeadingSeparator?: boolean }) => {
    // Only a System Manager can change System Settings. Checked before the row,
    // so its fetch never runs for others (it would 403).
    if (!hasRole('System Manager')) return null
    return <MaxFileSizeRow withLeadingSeparator={withLeadingSeparator} />
}

const MaxFileSizeRow = ({ withLeadingSeparator }: { withLeadingSeparator: boolean }) => {
    const { data, mutate } = useFrappeGetCall<{ message: number | null }>('frappe.client.get_single_value', {
        doctype: SYSTEM_SETTINGS,
        field: 'max_file_size',
    })

    return (
        <>
            {withLeadingSeparator && <Separator />}
            <SettingsFormRow>
                <div className="flex flex-col">
                    <SettingsFormLabel htmlFor="max_file_size">{_('Max file size')}</SettingsFormLabel>
                    <SettingsFormDescription id="max_file_size_description">
                        {_('Largest file anyone can upload on this site, in MB. Leave it empty to use the site default.')}
                    </SettingsFormDescription>
                </div>
                {/* Keyed on the stored value so a save reseeds the draft. */}
                {data && (
                    <MaxFileSizeInput
                        key={Number(data.message)}
                        storedMB={Number(data.message)}
                        onSaved={(mb) => mutate({ message: mb }, { revalidate: false })}
                    />
                )}
            </SettingsFormRow>
        </>
    )
}

/** Saves the limit in System Settings. Resolves with the limit now in force, in bytes. */
const useSaveMaxFileSize = () => {
    const { call } = useContext(FrappeContext) as FrappeConfig
    const [saving, setSaving] = useState(false)

    const save = (mb: number): Promise<number> => {
        setSaving(true)
        return call
            .post('frappe.client.set_value', { doctype: SYSTEM_SETTINGS, name: SYSTEM_SETTINGS, fieldname: 'max_file_size', value: mb })
            // 0 means the site default. Only the server knows what that is.
            .then(() => call.get('frappe.core.api.file.get_max_file_size'))
            .then((response: { message: number }) => response.message)
            .finally(() => setSaving(false))
    }

    return { save, saving }
}

/** 0 means the site default, shown as an empty field. */
const toDraft = (mb: number) => (mb ? String(mb) : '')

/** The site default in MB. Known only while it is in force, which is when nothing is stored. */
const getDefaultPlaceholder = (storedMB: number) => {
    const limit = Number(window.frappe?.boot?.max_file_size)
    return storedMB === 0 && limit > 0 ? String(Math.round(limit / MB)) : undefined
}

const MaxFileSizeInput = ({ storedMB, onSaved }: { storedMB: number; onSaved: (mb: number) => void }) => {
    const [draft, setDraft] = useState(toDraft(storedMB))
    const { save, saving } = useSaveMaxFileSize()

    const commit = () => {
        if (saving) return
        // Blank or 0 falls back to the site default.
        const value = draft.trim() || '0'
        // Whole MB only. The field is an integer.
        if (!/^\d+$/.test(value)) {
            setDraft(toDraft(storedMB))
            toast.error(_('Enter a whole number of MB, or leave it empty for the site default.'))
            return
        }
        const mb = Number(value)
        if (mb === storedMB) {
            setDraft(toDraft(storedMB))
            return
        }

        save(mb)
            .then((limit) => {
                // The composer reads this on every attach, so the new limit applies without a reload.
                if (window.frappe?.boot) window.frappe.boot.max_file_size = limit
                toast.success(_('Settings updated'))
                onSaved(mb)
            })
            .catch((error) => {
                setDraft(toDraft(storedMB))
                errorResponseToast(_('Could not update settings'), error)
            })
    }

    return (
        <div className="flex shrink-0 items-center gap-2">
            <Input
                id="max_file_size"
                aria-describedby="max_file_size_description"
                type="number"
                inputMode="numeric"
                enterKeyHint="done"
                min={0}
                step={1}
                // Native spinners aren't part of Espresso; arrow keys still step the value.
                className="w-20 text-end [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                placeholder={getDefaultPlaceholder(storedMB)}
                value={draft}
                disabled={saving}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                }}
            />
            <span className="text-base md:text-sm text-ink-gray-5">{_('MB')}</span>
        </div>
    )
}
