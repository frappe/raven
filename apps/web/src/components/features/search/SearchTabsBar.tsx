import React from 'react'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import _ from '@lib/translate'

export type SearchTab = 'messages' | 'files' | 'polls' | 'links'

const tabs = (): { key: SearchTab; label: string }[] => [
    { key: 'messages', label: _('Messages') },
    { key: 'files', label: _('Files') },
    { key: 'links', label: _('Links') },
    { key: 'polls', label: _('Polls') },
]

interface SearchTabsBarProps {
    activeTab: SearchTab
    setActiveTab: (tab: SearchTab) => void
}

/** The result tabs, on a row of their own: equal widths across it, taller on phones for touch. */
const SearchTabsBar: React.FC<SearchTabsBarProps> = ({ activeTab, setActiveTab }) => (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as SearchTab)} className="w-full">
        <TabsList
            variant="subtle"
            size="md"
            className="w-full"
        >
            {tabs().map(tab => (
                <TabsTrigger key={tab.key} value={tab.key} className="w-full min-h-9 md:min-h-0">
                    {tab.label}
                </TabsTrigger>
            ))}
        </TabsList>
    </Tabs>
)

export default SearchTabsBar