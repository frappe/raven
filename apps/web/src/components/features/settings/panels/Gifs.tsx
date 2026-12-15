import { DataField } from "@components/ui/form-elements"
import { hasRole } from "@lib/permissions"
import { KlipyPartnerPanelLink } from "@components/features/ChatInput/gifs/KlipyPartnerPanelLink"
import { AdminSettingsForm } from "./AdminSettingsForm"
import _, { withElements } from "@lib/translate"

const FORM_ID = "settings-gifs-form"

/**
 * The KLIPY key turns GIFs on. Boot carries it, so the GIF button follows a change on the next load.
 * Only a System Manager can change the key, so only they get the field.
 */
export const Gifs = () => (
    <AdminSettingsForm
        title={_("GIFs")}
        description={_("Let people search and send GIFs from KLIPY.")}
        formId={FORM_ID}
        systemManagerOnly
    >
        {hasRole("System Manager") && (
            <DataField
                name="klipy_api_key"
                label={_("KLIPY API Key")}
                formDescription={
                    <>
                        {withElements(_("Get a key from the {0}."), [<KlipyPartnerPanelLink className="underline" />])}{" "}
                        {_("Leave it empty to turn GIFs off.")}
                    </>
                }
                inputProps={{ autoComplete: "off", spellCheck: false }}
            />
        )}
    </AdminSettingsForm>
)

export default Gifs
