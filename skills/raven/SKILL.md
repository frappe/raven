---
name: raven
description: Raven chat app data model (workspaces, channels, DMs, threads, messages) and APIs. Use to read, summarize, search or send Raven messages, or to manage Raven channels, threads, members, polls or reminders.
---

# Raven

## Data model

```
Raven Workspace            name = workspace_name
 └─ Raven Channel          a channel, a DM, or a thread
     ├─ Raven Channel Member   user_id, is_admin
     └─ Raven Message          channel_id → Raven Channel
```

- **Raven User**: person or bot. `name` = user email (bot: bot name).
- **Raven Workspace**: group of channels. Members in **Raven Workspace Member**.
- **Raven Channel**: one table, three kinds of rows:
  - Channel: `type` is `Public`, `Private` or `Open`. `name` = `<workspace>-<channel_name>`, lowercase, spaces as hyphens (`Sales` + `Leads` gives `sales-leads`).
  - DM: `is_direct_message=1`, no workspace, users in `dm_user_1` and `dm_user_2`.
  - Thread: `is_thread=1`. `name` = name of the message that started it.
- **Raven Message**: `channel_id`, `text` (HTML), `content` (plain text), `owner` (sender), `creation`, `message_type` (`Text`, `Image`, `File`, `Voice`, `Poll`, `System`). Bot messages: `is_bot_message=1`, `bot`.
  - Thread start: `is_thread=1`. Replies have `channel_id` = that message name.
  - Quote reply (not a thread): `is_reply=1`, `linked_message` = quoted message.

## Rules

- Call the Raven API methods below. They do permission checks, notifications, realtime updates and unread counts. Use generic document reads and writes (list, get, create, update, delete) only when no Raven API does the task.
- Use the HTTP verb in the Verb column. A wrong verb fails with "Not permitted", which is not a permission problem. Send all writes with POST.
- Never create a Raven Message, Channel, Channel Member or Reaction document directly. Exception: join a thread (see Write).
- Do not use a generic document list on Raven Message, Raven Channel, Raven Poll or Raven Poll Vote. It silently returns only rows the user created. It is correct for Raven User, Raven Channel Member and Raven Workspace Member.
- Read max 50 messages per call. Page back with `before_message`.
- Skip `System` messages (joins, renames) unless asked.
- If you cannot see a channel, the user is not a member. Do not work around it.

## Read

| Task | API (`raven.api.` + ...) | Verb |
|---|---|---|
| My channels and DMs | `raven_channel.get_all_channels()`. Each row has `last_message_timestamp`. | any |
| Workspaces | `workspaces.get_list()` | any |
| Users | `raven_users.get_list()` | any |
| Channel members | `chat.get_channel_members(channel_id)` | GET |
| Messages, newest first | `chat_stream.get_messages_for_agent(channel_id, limit=50)`. Plain text `content`; does not mark as read. | GET |
| Older messages | `get_messages_for_agent(channel_id, before_message=<oldest name>)` while `has_old_messages` is true | GET |
| Thread replies | `get_messages_for_agent` with `channel_id` = thread name | GET |
| Poll options and votes | `raven_poll.get_poll(message_id)`. Each `poll.options` item has `name` (the `option_id`) and `option` (text). | any |
| My threads | `threads.get_all_threads(workspace, only_show_unread=0, limit=10)` | GET |
| Unread counts in channels | `raven_message.get_unread_count_for_channels()` | any |
| Unread threads | `threads.get_unread_threads()` | GET |
| Mentions and reactions to me | `notifications.get_notifications(notification_type="mention", unread_only=1)` | GET |
| Search messages | `search.sqlite_search(query, filters='{"channel_id": "sales-leads"}', limit=20)` | any |
| Saved messages | `raven_message.get_saved_messages(limit=20)` | any |
| Pinned messages | `raven_message.get_pinned_messages(channel_id)` | any |
| Files in a channel | `search.get_channel_files(channel_id)` | GET |
| Reminders, scheduled messages | `reminders.get_reminders()`, `scheduled_message.get_scheduled_messages()` | any |

## Write

Each write needs the user's approval. Use POST.

| Task | API (`raven.api.` + ...) |
|---|---|
| Send a message | `raven_message.send_message(channel_id, text)` |
| Quote reply | `send_message(channel_id, text, is_reply=1, linked_message)` |
| Start a thread | `threads.create_thread(message_id)` returns `{"thread_id"}`. Then `send_message` to that id. |
| Join a thread | Create a Raven Channel Member document `{"channel_id": <thread name>, "user_id": <current user>}`, when `send_message` says to join the thread first. |
| Get or make a DM | `raven_channel.create_direct_message_channel(user_id)` returns the channel name |
| React or unreact | `reactions.react(message_id, reaction="👍")` (second call removes it) |
| Create a channel | `raven_channel.create_channel(channel_name, channel_description, type, workspace)` |
| Add members | `raven_channel_member.add_channel_members(channel_id, members=[emails])` |
| Remove a member, leave | `raven_channel_member.remove_channel_member(user_id, channel_id)`, `raven_channel.leave_channel(channel_id)` |
| Pin or unpin | `raven_channel.toggle_pin_message(channel_id, message_id)` |
| Save or unsave | `raven_message.save_message(message_id, add="Yes")` (`"No"` to remove) |
| Forward | `raven_message.forward_message(message_receivers=[{"name": <channel or user>, "type": "Channel" or "User"}], message_id)` |
| Delete messages | `raven_message.delete_messages(message_ids=[...])` |
| Poll | `raven_poll.create_poll(channel_id, question, options=[{"option": "Yes"}, {"option": "No"}])` |
| Vote | `raven_poll.add_vote(message_id, option_id)`. Get `option_id` from `get_poll` first. Multi-choice poll: pass a list. |
| Schedule a message | `scheduled_message.create_scheduled_message(channel_id, text, scheduled_time)` |
| Remind me | `reminders.create_reminder(message_id, remind_at, description)` |
| Mark read | `raven_channel.mark_all_messages_as_read(channel_ids=[...])` |
| Join a workspace | `workspaces.join_workspace(workspace)` |

No API to edit a message or archive a channel. Update Raven Message `text` (sender only) or set Raven Channel `is_archived=1`.

Message `text` is HTML. Wrap each paragraph in `<p>`. Mention (notifies the user): `<span data-type="userMention" data-id="anna@example.com">@Anna</span>`.

Times: `YYYY-MM-DD HH:MM:SS`, site time zone. If unknown, read `time_zone` from System Settings before you compare times.

## Common requests

- **Summarize a channel**: find it in `get_all_channels`, read 50 messages with `get_messages_for_agent`. Page back only if the user asks for a longer period. Open threads only when they look important.
- **What did I miss**: get unread counts and unread mentions, then latest messages of unread channels.
- **Messages from the last N days**: no API reads across channels by time.
  1. Keep the rows of `get_all_channels` with `last_message_timestamp` after the cutoff.
  2. For each, page back until the oldest message is before the cutoff. Drop older messages.
  3. Skip alert channels, bot channels and bot messages unless asked. They can be most of the volume.
  4. A reply in an old thread does not show in its channel. Open a thread only when its start message is in the period, or when the user asks for threads.
- **Tell X something**: find X with a generic document list on Raven User, filters `{"full_name": ["like", "%X%"], "enabled": 1}`. Get the DM, then `send_message`.

## Links

Link each record you mention:

- Channel: `/raven/<workspace>/<channel name>`
- DM: `/raven/dm-channel/<channel name>`
- Message or thread: `/raven/message/<message name>`
