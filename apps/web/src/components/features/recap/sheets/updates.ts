import { Bell, Clock, MapPin, Mic, Smartphone, Sparkles, type LucideIcon } from "lucide-react"
import _ from "@lib/translate"

export type RecapUpdate = { icon: LucideIcon; title: string; note: string }

/** Product updates for the year's recap. Call while rendering so strings translate. */
export function recapUpdates(year: number): RecapUpdate[] {
    switch (year) {
        case 2026:
            return [
                { icon: Sparkles, title: _("Raven v3"), note: _("A new look, rebuilt end to end.") },
                { icon: Smartphone, title: _("Mobile app"), note: _("Raven on iOS and Android.") },
                { icon: Mic, title: _("Voice notes"), note: _("Say it instead of typing it.") },
                { icon: MapPin, title: _("Location and contacts"), note: _("Send a pin or a contact card.") },
                { icon: Clock, title: _("Scheduled messages"), note: _("Write it tonight, send it at nine.") },
                { icon: Bell, title: _("Reminders"), note: _("Get nudged about a message later.") },
            ]
        default:
            return []
    }
}
