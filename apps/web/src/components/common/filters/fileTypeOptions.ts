import { FileSpreadsheet, FileText, Image, Presentation } from 'lucide-react'
import _ from '@lib/translate'

export const FILE_TYPE_GROUPS: Record<string, string[]> = {
    pdf: ['PDF'],
    doc: ['DOC', 'DOCX', 'ODT', 'OTT', 'RTF', 'TXT', 'DOT', 'DOTX', 'DOCM', 'DOTM', 'PAGES'],
    ppt: ['PPT', 'PPTX', 'ODP', 'OTP', 'PPS', 'PPSX', 'POT', 'POTX', 'PPTM', 'PPSM', 'POTM', 'PPAM', 'PPA', 'KEY'],
    xls: ['XLS', 'XLSX', 'CSV', 'ODS', 'OTS', 'XLSB', 'XLSM', 'XLT', 'XLTX', 'XLTM', 'XLAM', 'XLA', 'NUMBERS'],
    image: ['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP', 'SVG', 'BMP', 'TIFF', 'HEIC', 'HEIF', 'AVIF', 'ICO'],
}

export const expandFileTypeGroups = (groups: string[]): string[] => {
    const out = new Set<string>()
    for (const g of groups) FILE_TYPE_GROUPS[g]?.forEach((ext) => out.add(ext))
    return [...out]
}

/** Read by FileTypeFilter, the mobile filter sheet (as chips) and the active-filter badges.
 *  Called at render, so labels translate after boot. */
export const fileTypeOptions = () => [
    { id: 'pdf', label: _('PDFs'), icon: FileText },
    { id: 'doc', label: _('Documents'), icon: FileText },
    { id: 'ppt', label: _('Presentations'), icon: Presentation },
    { id: 'xls', label: _('Spreadsheets'), icon: FileSpreadsheet },
    { id: 'image', label: _('Images'), icon: Image },
]

/**
 * Selected ids as "PDFs, Images". Listed in fileTypeOptions() order rather than the order
 * boxes were ticked, so the wording is stable — the trigger and the active-filter badge
 * both read from here and can't word the same selection differently. `maxNamed` caps the
 * list: past it the tail becomes "and N more".
 */
export const formatFileTypeNames = (ids: string[], maxNamed?: number): string => {
    const names = fileTypeOptions()
        .filter((option) => ids.includes(option.id))
        .map((option) => option.label)
    if (maxNamed && names.length > maxNamed) {
        return _('{0} and {1} more', [names.slice(0, maxNamed).join(', '), String(names.length - maxNamed)])
    }
    return names.join(', ')
}
