import type { CallError, JoinOptions } from "@frappe/finch"
import type { CallApi } from "./callApi"
import { isRefusal } from "./callErrors"

/**
 * Gets Finch its grants from the server: the first one joins the channel's call,
 * the later ones only keep the user in that same call.
 */
export const createGetGrant = (channelID: string, api: CallApi, Refusal: typeof CallError): JoinOptions["getGrant"] => {
    let call = ""
    return async ({ clientId }) => {
        try {
            const joined = await (call ? api.renew(call, clientId) : api.join(channelID, clientId))
            call = joined.call
            return joined.grant
        } catch (error) {
            // Finch retries a renewal after any other error.
            throw call && isRefusal(error) ? new Refusal("access_denied", "Renewal refused", { cause: error }) : error
        }
    }
}
