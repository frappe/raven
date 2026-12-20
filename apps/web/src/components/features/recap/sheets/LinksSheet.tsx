import type { CSSProperties } from "react"
import { Globe } from "lucide-react"
import _, { withElements } from "@lib/translate"
import { siteOrigin } from "@lib/site"
import { BrandIcon } from "@components/features/message/renderers/BrandIcons"
import { allProviderOptions } from "@components/common/filters/providerOptions"
import { formatNumber } from "../format"
import type { SheetProps } from "../types"
import { Numeral } from "./Odometer"
import { OWN_SITE, siteAside } from "./copy/siteCopy"
import { Statement } from "./Statement"

/** How many links the viewer shared, and the sites they went to most. */
export function LinksSheet({ recap }: SheetProps) {
    const links = recap.links
    if (!links) return null
    const top = links.sites[0]
    const host = new URL(siteOrigin()).host
    return (
        <>
            <div className="copy">
                <Statement sentence={linksSentence(links.count, !!recap.images)} figure={<Numeral value={links.count} />} tailDelay="560ms" />
                {top && top.count > 1 && (
                    <p className="note" data-in="blur" style={{ "--d": "1300ms" } as CSSProperties}>
                        <LinksNote count={top.count} provider={top.provider} />
                    </p>
                )}
            </div>
            <div className="figure">
                <div className="card list" role="list" data-in="rise" style={{ "--d": "420ms", "--rows": "700ms", "--bars": "1050ms" } as CSSProperties}>
                    {links.sites.map((site, position) => (
                        <div key={site.provider} role="listitem" className={position === 0 ? "row top" : "row"} style={{ "--k": position, "--share": site.count / top.count } as CSSProperties}>
                            <i className="fill" />
                            <SiteIcon provider={site.provider} />
                            <span className="name"><span className="pan">{site.provider === OWN_SITE ? host : site.provider}</span></span>
                            <span className="count">{formatNumber(site.count)}</span>
                        </div>
                    ))}
                    {links.others > 0 && (
                        <div className="row rest" role="listitem" style={{ "--k": links.sites.length } as CSSProperties}>
                            <Globe className="icon" aria-hidden="true" />
                            <span className="name"><span className="pan">{_("Everywhere else")}</span></span>
                            <span className="count">{formatNumber(links.others)}</span>
                        </div>
                    )}
                </div>
            </div>
        </>
    )
}

/** The opening sentence: it follows on from the images sheet when that one was shown. */
function linksSentence(count: number, afterImages: boolean): string {
    if (afterImages) return count === 1 ? _("And you passed along {0} link.") : _("And you passed along {0} links.")
    return count === 1 ? _("You passed along {0} link.") : _("You passed along {0} links.")
}

/** One translated sentence per shape, with the count in bold; the aside, when there is one, follows as its own sentence. */
function LinksNote({ count, provider }: { count: number; provider: string }) {
    const bold = <strong>{formatNumber(count)}</strong>
    const aside = siteAside(provider)
    return (
        <>
            {provider === OWN_SITE ? withElements(_("{0} of them opened something on your own site."), [bold]) : withElements(_("{0} of them went to {1}."), [bold, provider])}
            {aside && ` ${aside}`}
        </>
    )
}

/** The provider's brand glyph or icon from the search filter's options, or a globe for sites without one. */
export function SiteIcon({ provider }: { provider: string }) {
    const option = allProviderOptions().find(({ id }) => id === provider)
    if (option?.brand) return <BrandIcon brand={option.brand} className="icon brand" />
    const Icon = option?.icon ?? Globe
    return <Icon className="icon" aria-hidden="true" />
}
