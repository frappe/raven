import _ from "@lib/translate"

/** Links into the viewer's own site; they can point at any app on it. */
export const OWN_SITE = "Site Document Link"

/** A short line about the top site; empty for the viewer's own site and unknown providers. */
export function siteAside(provider: string): string {
    switch (provider) {
        case "YouTube":
            return _("Plenty to watch.")
        case "YouTube Music":
            return _("Songs and playlists.")
        case "Spotify":
            return _("Music was part of the year.")
        case "Apple Music":
            return _("Albums and songs.")
        case "Apple Podcasts":
            return _("Shows and episodes.")
        case "SoundCloud":
            return _("Tracks and mixes.")
        case "Loom":
            return _("Explained on video.")
        case "Vimeo":
            return _("Videos and films.")
        case "Reddit":
            return _("Threads and discussion.")
        case "X":
            return _("Posts from around the internet.")
        case "GitHub":
            return _("Code, issues and pull requests.")
        case "Hacker News":
            return _("Tech news and discussion.")
        case "Figma":
            return _("Designs and prototypes.")
        case "Wikipedia":
            return _("Handy for settling a question.")
        case "Google Meet":
            return _("Calls get set up here too.")
        case "Zoom":
            return _("Meetings and calls.")
        case "Frappe":
            return _("Frappe's own sites and docs.")
        case "Frappe Meet":
            return _("Calls with the team.")
        default:
            return ""
    }
}
