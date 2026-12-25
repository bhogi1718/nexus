# Nexus roadmap

Nexus is an open-source, end-to-end encrypted messenger for people. It is not an organisation or business product: no admin consoles, audit logs or business messaging.

The feature list below comes from a survey of what WhatsApp offers (December 2026). WhatsApp's help centre and blog are the primary references; several dated items were only available from third-party round-ups.

Rule for every feature: message content stays end-to-end encrypted. If a feature would let the server read content, it is redesigned or left out.

## Messaging
- [x] Reply to a message (quoted)
- [x] Emoji reactions
- [x] Edit a sent message
- [x] Delete for everyone
- [x] Forward a message (text)
- [x] Text formatting: *bold*, _italic_, ~strikethrough~, `code`
- [x] Search inside a chat
- [x] Star messages
- [x] Message info (sent, delivered, read)
- [x] List the links and files in a chat
- [x] Voice messages (up to 5 minutes)
- [x] Polls
- [x] View-once photos
- [x] Scheduled messages (up to 30 days ahead)
- [x] Share a contact
- [x] Share a location
- [ ] Link previews made on the sender's device

## Chats
- [x] Chat filters: all, unread, favourites
- [x] Mark a chat as unread
- [x] Clear a chat
- [x] Pin chats
- [x] Archive chats
- [x] Mute notifications
- [x] Disappearing messages
- [x] Export a chat
- [x] App lock (PIN on this device)
- [x] Wallpapers

## Privacy and safety
- [x] Block a user
- [x] Two-step verification (PIN on top of the email code)
- [x] Choose who sees your about line (everyone, contacts, nobody)
- [x] Warning for messages from unknown senders

## Larger pieces (each needs a written design first)
- [x] Several devices per account, with encrypted chat history backup
- [x] Group chats with end-to-end encryption (up to 32 people; each message encrypted once per member)
- [x] One-to-one voice and video calls (WebRTC, call setup end-to-end encrypted; STUN only)
- [x] Text status updates, end-to-end encrypted, gone after 24 hours
- [x] Usernames

## Already in Nexus
One-to-one encrypted chat, encrypted files, typing indicator, delivery and read ticks, online and last seen, privacy toggles, contacts and nicknames, safety numbers, key-change warnings, drafts, desktop notifications, installable PWA.
