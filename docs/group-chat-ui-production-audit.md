# Akiba Group Chat UI — Production Polish Audit

**Repository:** `aogajoseph/akiba`  
**Base:** `main`  
**Branch:** `audit/group-chat-production-ui`  
**Scope:** UI/UX audit and recommendations only. No chat behaviour, database, authorization, or styling has been changed in this audit PR.

## Executive assessment

Akiba's group chat already has a substantial functional foundation: persisted messages, group-scoped access checks, realtime delivery, older-message pagination, replies, edit/delete, attachments, reactions, typing indicators, presence, and unread tracking. The next step should not be to add more chat features. It should be to make the existing capabilities feel like one coherent, calm, production-grade conversation surface.

The main visual weakness is that the interface is composed of several separately styled layers (page heading, chat header, presence strip, message viewport, composer, attachment/reaction controls). The light theme is clean but somewhat generic; the dark theme is incomplete, with several elements retaining light-theme text, borders, and control treatments. Message-level controls and repeated metadata also create avoidable visual noise.

**Recommendation:** run a focused visual-design pass over the existing chat surface, preserving all current data flows and permissions. Treat this as a UI-only milestone; do not expand the messaging feature set or change its schema as part of the polish.

## Findings and recommendations

### P0 — Complete the dark-theme treatment

**Evidence:** `app/groups/[groupId]/group-chat.module.css` contains dark overrides for message bubbles, the message viewport, composer textarea, reactions, attachments and the older-message button. Several adjacent surfaces still rely on their light-theme defaults.

Areas that need a coordinated dark treatment:

- `.chatHeader`, its heading and supporting text.
- `.connection` and `.secureLabel` status chips.
- `.emptyState`, `.emptyIcon` and empty-state copy.
- `.loadingCard`, `.accessCard`, `.accessIcon` and spinner.
- `.inlineError` and attachment error feedback.
- Composer border/surface, focus ring and remaining attachment controls.
- Presence text and any secondary metadata not covered by the existing overrides.

**Recommendation:** define a small set of chat-specific surface, border, primary-text, secondary-text and status tokens for dark mode, then apply them consistently to every chat state. Avoid blanket `!important` transparency rules as the main theme strategy; explicitly style the header, viewport, composer and state panels. Keep the current light-theme declarations unchanged.

**Acceptance:** no white/light-grey islands, low-contrast labels, or light-theme borders remain when the app is in dark mode. Check loading, empty, populated, error, reply/edit, attachment, reaction and delete-confirmation states—not just the normal message list.

### P0 — Give the conversation one clear visual hierarchy

**Evidence:** the authenticated page `app/workspace/groups/[groupId]/chat/page.tsx` renders a page-level `Group chat` heading and supporting sentence, then `GroupChat` renders a second `Group chat` heading with another access explanation.

**Recommendation:** retain the page's shared Akiba workspace header and group navigation, but make the conversation surface itself the focal point. Remove the repeated title treatment in favour of a compact conversation toolbar: group identity/context, a concise member/online summary, and a quiet connection state. Use a single clear title and avoid repeating access/security copy already implied by group membership.

The toolbar, presence summary, message timeline and composer should read as one integrated chat panel, not four independent cards or strips.

### P1 — Improve message rhythm and scanability

**Evidence:** each message currently repeats the author and a full medium-date/short-time timestamp. Every message also renders an avatar, including consecutive messages from the same person. There are no visible date separators in the message list.

**Recommendation:**

- Add subtle date separators (Today, Yesterday, or a localized date) when the calendar day changes.
- Group consecutive messages from the same author within a short time window: show the avatar/name on the first message and reduce repeated metadata on subsequent messages.
- Use a compact time treatment for individual messages; expose the full localized date/time on hover/focus or an accessible description.
- Preserve the clear incoming/outgoing distinction, but refine bubble padding, line length and vertical spacing to create a calmer reading rhythm.
- Keep reply previews visually subordinate and make the original-message jump affordance clear.

This will make busy conversations substantially easier to scan without changing message data.

### P1 — Reduce persistent message-action clutter

**Evidence:** Reply is rendered on every message, and Edit/Delete are rendered for the author's messages. The action row is always present with opacity, rather than appearing in response to intent.

**Recommendation:** reveal actions on hover and keyboard focus for desktop, and use a compact overflow/action affordance on touch devices. Keep actions discoverable and keyboard accessible. Ensure focus-within exposes the same controls as hover. Do not hide important actions solely behind hover.

### P1 — Make the composer feel like the primary action

**Evidence:** the composer currently combines a resizable textarea, a separate attachment-picker row, character/keyboard guidance and a send button. Reply/edit context is displayed in a separate strip above it.

**Recommendation:**

- Visually integrate the textarea, attachment action and send action into one anchored composer surface.
- Give the composer a stronger but restrained boundary from the timeline, with a clear focus state.
- Keep attachment chips compact and ensure long filenames wrap or truncate without pushing the send action off-screen.
- Show keyboard guidance as quiet helper text on larger screens; simplify it on narrow screens.
- Preserve the 1,000-character limit and current Enter/Shift+Enter behaviour.
- When replying or editing, use a compact context row integrated into the composer rather than an additional disconnected panel.

The composer should remain easy to reach on mobile without obscuring the message list or keyboard.

### P1 — Improve the message viewport and pagination experience

**Evidence:** the message viewport uses a viewport-height calculation (`max-height: calc(100vh - 360px)`, with a separate mobile calculation). Older messages are prepended through keyset pagination, but the current UI does not visibly indicate a date/history boundary.

**Recommendation:**

- Use a more resilient layout based on the available app viewport (including mobile browser chrome and safe-area insets), rather than relying only on fixed subtraction from `100vh`.
- Preserve the reader's exact scroll position when older messages are prepended.
- Keep the newest-message anchor and auto-scroll only when the reader is already near the bottom.
- Consider a discreet “new messages” affordance when new messages arrive while the reader is browsing older content.
- Give the loading-earlier control a lighter, more integrated treatment.

### P2 — Make presence useful without making it noisy

**Evidence:** `GroupChatPresence` renders an online count, a list of online names, and offline/last-seen text in the same strip.

**Recommendation:** reduce this to a compact presence summary (for example, online count plus a small avatar/name preview). Keep detailed last-seen information secondary or available on demand. This will reduce header density and avoid turning presence into a second activity feed. Retain the existing presence service and membership restrictions.

### P2 — Refine feedback and recovery states

**Evidence:** loading, access-denied, connection and send-error states exist, but they are styled as separate generic cards/alerts. The connection label communicates connecting/live/reconnecting, while the initial error state does not expose a clear retry action.

**Recommendation:**

- Use skeleton message rows for initial loading rather than a lone spinner.
- Distinguish temporary connection loss from a message-send failure.
- Add an explicit retry/reload action for recoverable initial-load failures.
- Keep send failures close to the composer and preserve the draft and attachments.
- Use concise, consistent inline feedback and avoid large red blocks for recoverable issues.
- Ensure status changes are announced accessibly without repeatedly interrupting screen readers.

### P2 — Tighten responsive and accessibility details

**Evidence:** the CSS has breakpoints at 700px and 380px, and the chat uses a scrollable message viewport with a textarea and several icon/action controls.

**Recommendation:**

- Validate the actual group-chat route at narrow mobile widths, short viewport heights, tablet and wide desktop.
- Respect mobile safe areas and virtual-keyboard resizing.
- Ensure the message viewport has a clear accessible label and sensible focus behaviour when opening the conversation or jumping to a reply.
- Provide visible focus states for every icon button, reaction picker, attachment action and message menu.
- Ensure colour is not the only way to distinguish connection or message state.
- Verify reduced-motion behaviour for scroll/highlight transitions and loading animation.

## Suggested visual direction

Use a **quiet, editorial conversation workspace** rather than a consumer-messenger clone:

- One restrained conversation toolbar.
- A softly defined, full-height message canvas with comfortable reading width.
- Subtle day dividers and grouped messages.
- Distinct but muted incoming and outgoing bubbles.
- Contextual message actions instead of always-visible controls.
- A single integrated composer with a clear primary send action.
- A complete, consistent light and dark theme.
- Minimal decorative labels, pills and redundant helper copy.

The existing Akiba green should remain the primary action colour. Use neutral surfaces and typography for the majority of the interface; reserve accent colour for primary actions, focus and meaningful state.

## Implementation sequence

1. **Visual foundation:** unify panel hierarchy and complete dark-mode surfaces/typography.
2. **Conversation readability:** add date separators, message grouping and compact metadata.
3. **Interaction polish:** contextual message actions, integrated composer and refined reply/edit context.
4. **Viewport and responsive polish:** preserve scroll position, improve mobile viewport handling and safe areas.
5. **State/accessibility pass:** loading, errors, retry, keyboard/focus and reduced-motion treatment.

## Guardrails

- Preserve current message persistence, realtime delivery, keyset pagination, replies, edit/delete, attachments, reactions, typing, presence and unread-count behaviour.
- Do not alter Supabase policies, migrations, storage rules, RPCs or message schema in a visual-polish PR.
- Do not change group membership or finance workflows.
- Keep light-mode rendering stable while improving dark mode.
- Validate with real authenticated group members and at least two concurrent sessions; test a non-member denial path as a security regression check.

## Files reviewed

- `app/workspace/groups/[groupId]/chat/page.tsx` — authenticated route, workspace shell and group navigation.
- `app/groups/[groupId]/group-chat.tsx` — conversation state, message loading/sending, realtime, pagination and message interactions.
- `app/groups/[groupId]/group-chat.module.css` — chat layout, responsive rules and theme overrides.
- `app/groups/[groupId]/group-chat-extras.tsx` — attachments, presence and reactions.
- `docs/akiba-group-chat-technical-spec.md` — intended group-chat product/security boundaries.

**Audit conclusion:** the feature foundation is already rich. The highest-value next step is a disciplined visual consolidation and dark-mode completion—not another feature expansion.
