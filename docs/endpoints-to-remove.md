# Endpoints to remove later

Whitelisted endpoints that the web app (`apps/web`) and the native app (`apps/native`) no longer call. Checked on 2026-12-29 against `develop`.

Nothing is waiting to be removed. The endpoints left over from the v2 frontend and the old mobile app were removed in December 2026.

Before deleting an endpoint, search `apps/web`, `packages`, `skills` and `raven`. Some method names are built at runtime, like `raven.api.notification.${method}` in `apps/web/src/lib/push.ts`.

## Keep, even though `apps/web` doesn't call them

| Endpoint | Why |
|---|---|
| `raven.api.native.boot` | The native app uses it. |
| `raven.api.raven_mobile.get_client_id` | The native app uses it. |
| `raven.api.raven_mobile.create_oauth_client` | Run with `bench execute`. It doesn't need `@frappe.whitelist`. |
| `raven.raven_integrations.doctype.raven_incoming_webhook.raven_incoming_webhook.handle_incoming_webhook` | Called by outside systems. |
| `raven.api.raven_channel.get_channels` | The Desk "Send a Raven" dialog uses it. |
| `raven.api.raven_message.get_timeline_message_content` | The Desk form timeline uses it. |
| `raven.api.raven_channel.mark_all_messages_as_read` | Agents use it. It is listed in `skills/raven/SKILL.md`. |
| `raven.api.raven_channel_member.remove_channel_member` | Agents use it. It is listed in `skills/raven/SKILL.md`. |
| `raven.api.raven_channel.transfer_channel_to_workspace` | An open pull request adds the screen that calls it. Has tests in `raven/tests/test_transfer_channel.py`. |
