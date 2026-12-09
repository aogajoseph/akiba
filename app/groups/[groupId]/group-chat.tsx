"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import styles from "./group-chat.module.css";
import { GroupChatAttachmentPicker, GroupChatAttachmentList, GroupChatPresence, GroupChatReactions, uploadGroupChatAttachments } from "./group-chat-extras";

const PAGE_SIZE = 30;
// The messages table enforces a non-empty body. This reserved marker keeps
// attachment-only messages valid without exposing placeholder copy in chat.
const ATTACHMENT_ONLY_BODY = "[attachment]";

type MessageRow = {
  id: string;
  group_id: string;
  author_id: string;
  body: string;
  created_at: string;
  parent_message_id: string | null;
  edited_at: string | null;
  deleted_at: string | null;
};

type ChatMessage = MessageRow & {
  authorName: string;
  avatarUrl: string | null;
  isMine: boolean;
  replyPreview: string | null;
};

type ProfileRow = {
  user_id: string;
  display_name: string | null;
  username: string;
  avatar_path: string | null;
};

type MessageCursor = Pick<MessageRow, "created_at" | "id">;

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map<string, ChatMessage>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return Array.from(byId.values()).sort((a, b) => {
    const timeOrder = a.created_at.localeCompare(b.created_at);
    return timeOrder || a.id.localeCompare(b.id);
  });
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatFullDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(value));
}

function getLocalDayKey(value: string) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth(), date.getDate()].join("-");
}

function formatDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (getLocalDayKey(value) === getLocalDayKey(today.toISOString())) return "Today";
  if (getLocalDayKey(value) === getLocalDayKey(yesterday.toISOString())) return "Yesterday";

  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(date);
}

function isGroupedMessage(previous: ChatMessage | undefined, current: ChatMessage) {
  if (!previous || previous.author_id !== current.author_id) return false;
  if (getLocalDayKey(previous.created_at) !== getLocalDayKey(current.created_at)) return false;

  const elapsed = new Date(current.created_at).getTime() - new Date(previous.created_at).getTime();
  return elapsed >= 0 && elapsed <= 5 * 60 * 1000;
}

function formatTypingIndicator(names: string[]) {
  if (names.length === 1) return names[0] + " is typing…";
  if (names.length === 2) return names[0] + " and " + names[1] + " are typing…";
  if (names.length > 2) {
    const others = names.length - 2;
    return names[0] + ", " + names[1] + " and " + others + (others === 1 ? " other are typing…" : " others are typing…");
  }
  return "";
}

export default function GroupChat({ groupId }: { groupId: string }) {
  const [groupName, setGroupName] = useState("Group conversation");
  const [currentUserId, setCurrentUserId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [mutatingMessageId, setMutatingMessageId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [connection, setConnection] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [newMessagesCount, setNewMessagesCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [sendError, setSendError] = useState("");
  const [attachmentRefreshKeys, setAttachmentRefreshKeys] = useState<Record<string, number>>({});
  const [reactionRefreshKeys, setReactionRefreshKeys] = useState<Record<string, number>>({});
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [pendingAttachmentMessageId, setPendingAttachmentMessageId] = useState<string | null>(null);
  const clientRef = useRef<ReturnType<typeof createClient> | null>(null);
  const currentUserIdRef = useRef("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatContainerRef = useRef<HTMLElement | null>(null);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const lastReadCursorRef = useRef<string | null>(null);
  const initialScrollDoneRef = useRef(false);
  const wasAtBottomRef = useRef(true);
  const pendingScrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const latestMessageIdRef = useRef<string | null>(null);
  const chatChannelRef = useRef<RealtimeChannel | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);
  const typingBroadcastAtRef = useRef(0);
  const typingTimeoutsRef = useRef<Map<string, number>>(new Map());
  const typingNameCacheRef = useRef<Map<string, string>>(new Map());
  const replyHighlightTimerRef = useRef<number | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);

  const hydrateMessages = useCallback(async (rows: MessageRow[], userId: string) => {
    const client = clientRef.current;
    if (!client || rows.length === 0) return [];

    const authorIds = Array.from(new Set(rows.map((row) => row.author_id)));
    const { data: profiles } = await client
      .from("akiba_profiles")
      .select("user_id,display_name,username,avatar_path")
      .in("user_id", authorIds);

    const profileById = new Map<string, ProfileRow>();
    for (const profile of (profiles ?? []) as ProfileRow[]) {
      profileById.set(profile.user_id, profile);
    }

    const parentIds = Array.from(new Set(rows.map((row) => row.parent_message_id).filter((id): id is string => Boolean(id))));
    const parentBodies = new Map<string, string>();
    if (parentIds.length) {
      const { data: parents } = await client.from("akiba_group_messages")
        .select("id,body,deleted_at").in("id", parentIds);
      for (const parent of parents ?? []) {
        parentBodies.set(parent.id, parent.deleted_at ? "This message was deleted" : parent.body);
      }
    }

    return rows.map((row) => {
      const profile = profileById.get(row.author_id);
      return {
        ...row,
        authorName: profile?.display_name?.trim() || profile?.username || "Akiba member",
        avatarUrl: profile?.avatar_path
          ? client.storage.from("avatars").getPublicUrl(profile.avatar_path).data.publicUrl
          : null,
        isMine: row.author_id === userId,
        replyPreview: row.parent_message_id ? parentBodies.get(row.parent_message_id) ?? "Original message unavailable" : null,
      } satisfies ChatMessage;
    });
  }, []);

  const loadLatest = useCallback(async (replace = false) => {
    const client = clientRef.current;
    const userId = currentUserIdRef.current;
    if (!client || !userId) return;

    const { data, error } = await client
      .from("akiba_group_messages")
      .select("id,group_id,author_id,body,created_at,parent_message_id,edited_at,deleted_at")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE);

    if (error) {
      setErrorMessage("We couldn't load this group's messages. Please try again.");
      return;
    }

    const rows = (data ?? []) as MessageRow[];
    const hydrated = await hydrateMessages(rows, userId);
    setMessages((current) => mergeMessages(replace ? [] : current, hydrated));
    setHasMore(rows.length === PAGE_SIZE);
    setStatus("ready");
  }, [groupId, hydrateMessages]);

  const loadMessage = useCallback(async (messageId: string) => {
    const client = clientRef.current;
    const userId = currentUserIdRef.current;
    if (!client || !userId) return;

    const { data, error } = await client
      .from("akiba_group_messages")
      .select("id,group_id,author_id,body,created_at,parent_message_id,edited_at,deleted_at")
      .eq("group_id", groupId)
      .eq("id", messageId)
      .maybeSingle();

    if (error || !data) return;
    const hydrated = await hydrateMessages([data as MessageRow], userId);
    setMessages((current) => mergeMessages(current, hydrated));
  }, [groupId, hydrateMessages]);

  useEffect(() => {
    let active = true;
    let channel: RealtimeChannel | null = null;

    async function initialize() {
      try {
        const client = createClient();
        clientRef.current = client;

        const { data: authData, error: authError } = await client.auth.getUser();
        if (!active) return;
        if (authError || !authData.user) {
          setStatus("denied");
          setErrorMessage("Sign in to view this group's conversation.");
          return;
        }

        const userId = authData.user.id;
        currentUserIdRef.current = userId;
        const { data: group, error: groupError } = await client
          .from("akiba_groups")
          .select("id,name,status")
          .eq("id", groupId)
          .eq("status", "active")
          .maybeSingle();

        if (!active) return;
        if (groupError || !group) {
          setStatus("denied");
          setErrorMessage("This group is unavailable, inactive, or you don't have access to it.");
          return;
        }

        const { data: membership, error: membershipError } = await client
          .from("akiba_group_memberships")
          .select("role,status")
          .eq("group_id", groupId)
          .eq("user_id", userId)
          .eq("status", "active")
          .maybeSingle();

        if (!active) return;
        if (membershipError || !membership) {
          setStatus("denied");
          setErrorMessage("Only current group members can view this conversation.");
          return;
        }

        setGroupName(group.name);
        setCurrentUserId(userId);
        clientRef.current = client;
        const { data: initialRows, error: initialError } = await client
          .from("akiba_group_messages")
          .select("id,group_id,author_id,body,created_at,parent_message_id,edited_at,deleted_at")
          .eq("group_id", groupId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(PAGE_SIZE);

        if (!active) return;
        if (initialError) {
          setStatus("error");
          setErrorMessage("We couldn't load this group's messages. Please try again.");
          return;
        }

        const rows = (initialRows ?? []) as MessageRow[];
        const hydrated = await hydrateMessages(rows, userId);
        if (!active) return;
        setMessages(mergeMessages([], hydrated));
        setHasMore(rows.length === PAGE_SIZE);
        setStatus("ready");

        channel = client
          .channel("group:" + groupId + ":chat", { config: { private: true } })
          .on("broadcast", { event: "message_created" }, ({ payload }) => {
            const event = payload as { group_id?: string; message_id?: string };
            if (event.group_id === groupId && event.message_id) {
              void loadMessage(event.message_id);
            }
          })
          .on("broadcast", { event: "message_updated" }, ({ payload }) => {
            const event = payload as { group_id?: string; message_id?: string };
            if (event.group_id === groupId && event.message_id) void loadMessage(event.message_id);
          })
          .on("broadcast", { event: "reaction_changed" }, ({ payload }) => {
            const event = payload as { group_id?: string; message_id?: string };
            if (event.group_id === groupId && event.message_id) {
              setReactionRefreshKeys((current) => ({ ...current, [event.message_id!]: (current[event.message_id!] ?? 0) + 1 }));
            }
          })
          .on("broadcast", { event: "typing" }, ({ payload }) => {
            const event = payload as { group_id?: string; user_id?: string };
            const typingUserId = event.user_id;
            if (event.group_id !== groupId || !typingUserId || typingUserId === currentUserIdRef.current) return;
            const previous = typingTimeoutsRef.current.get(typingUserId);
            if (previous) window.clearTimeout(previous);
            const timeout = window.setTimeout(() => {
              setTypingUsers((current) => { const next = { ...current }; delete next[typingUserId]; return next; });
              typingTimeoutsRef.current.delete(typingUserId);
            }, 2600);
            typingTimeoutsRef.current.set(typingUserId, timeout);
            const cachedName = typingNameCacheRef.current.get(typingUserId);
            if (cachedName) {
              setTypingUsers((current) => ({ ...current, [typingUserId]: cachedName }));
            } else {
              setTypingUsers((current) => ({ ...current, [typingUserId]: "A member" }));
              void client.from("akiba_profiles")
                .select("display_name,username")
                .eq("user_id", typingUserId)
                .maybeSingle()
                .then(({ data }) => {
                  if (!data || !typingTimeoutsRef.current.has(typingUserId)) return;
                  const name = data.display_name?.trim() || data.username || "A member";
                  typingNameCacheRef.current.set(typingUserId, name);
                  setTypingUsers((current) => current[typingUserId]
                    ? { ...current, [typingUserId]: name }
                    : current);
                });
            }
          })
          .on("broadcast", { event: "typing_stopped" }, ({ payload }) => {
            const event = payload as { group_id?: string; user_id?: string };
            const typingUserId = event.user_id;
            if (event.group_id !== groupId || !typingUserId) return;
            const timeout = typingTimeoutsRef.current.get(typingUserId);
            if (timeout) window.clearTimeout(timeout);
            typingTimeoutsRef.current.delete(typingUserId);
            setTypingUsers((current) => { const next = { ...current }; delete next[typingUserId]; return next; });
          })
          .on("broadcast", { event: "attachments_created" }, ({ payload }) => {
            const event = payload as { group_id?: string; message_id?: string };
            if (event.group_id === groupId && event.message_id) {
              setAttachmentRefreshKeys((current) => ({ ...current, [event.message_id!]: (current[event.message_id!] ?? 0) + 1 }));
            }
          })
          .on("broadcast", { event: "message_deleted" }, ({ payload }) => {
            const event = payload as { group_id?: string; message_id?: string };
            if (event.group_id === groupId && event.message_id) void loadMessage(event.message_id);
          });
        chatChannelRef.current = channel;
        channel.subscribe((channelStatus) => {
            if (!active) return;
            if (channelStatus === "SUBSCRIBED") {
              setConnection("connected");
              // Recover messages missed during a temporary disconnect.
              void loadLatest(false);
            } else if (
              channelStatus === "CHANNEL_ERROR" ||
              channelStatus === "TIMED_OUT" ||
              channelStatus === "CLOSED"
            ) {
              setConnection("reconnecting");
            }
          });
      } catch {
        if (!active) return;
        setStatus("error");
        setErrorMessage("Akiba chat couldn't connect. Check your connection and try again.");
      }
    }

    void initialize();

    return () => {
      active = false;
      chatChannelRef.current = null;
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      for (const timeout of typingTimeoutsRef.current.values()) window.clearTimeout(timeout);
      typingTimeoutsRef.current.clear();
      typingNameCacheRef.current.clear();
      if (replyHighlightTimerRef.current) window.clearTimeout(replyHighlightTimerRef.current);
      if (channel && clientRef.current) {
        void clientRef.current.removeChannel(channel);
      }
      clientRef.current = null;
    };
  }, [groupId, hydrateMessages, loadLatest, loadMessage]);

  async function loadOlderMessages() {
    const client = clientRef.current;
    const oldest = messages[0];
    if (!client || !oldest || loadingOlder || !hasMore) return;

    setLoadingOlder(true);
    setHistoryError("");
    const cursor = oldest as MessageCursor;
    const { data, error } = await client
      .from("akiba_group_messages")
      .select("id,group_id,author_id,body,created_at,parent_message_id,edited_at,deleted_at")
      .eq("group_id", groupId)
      .or(
        "created_at.lt." + cursor.created_at +
          ",and(created_at.eq." + cursor.created_at + ",id.lt." + cursor.id + ")",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE);

    if (error) {
      setHistoryError("Earlier messages couldn't be loaded. Check your connection and retry.");
      setLoadingOlder(false);
      return;
    }

    setHistoryError("");

    const rows = (data ?? []) as MessageRow[];
    const hydrated = await hydrateMessages(rows, currentUserId);
    if (hydrated.length) {
      const viewport = messagesViewportRef.current;
      if (viewport) pendingScrollRestoreRef.current = { scrollHeight: viewport.scrollHeight, scrollTop: viewport.scrollTop };
      setMessages((current) => mergeMessages(current, hydrated));
    }
    setHasMore(rows.length === PAGE_SIZE);
    setLoadingOlder(false);
  }

  async function retryInitialLoad() {
    window.location.reload();
  }

  async function jumpToRepliedMessage(messageId: string) {
    if (replyHighlightTimerRef.current) window.clearTimeout(replyHighlightTimerRef.current);
    if (!document.getElementById("message-" + messageId)) {
      await loadMessage(messageId);
    }
    setHighlightedMessageId(messageId);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById("message-" + messageId)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
    replyHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId((current) => current === messageId ? null : current);
      replyHighlightTimerRef.current = null;
    }, 2800);
  }

  function sendTypingSignal(eventName: "typing" | "typing_stopped") {
    const channel = chatChannelRef.current;
    const userId = currentUserIdRef.current;
    if (!channel || !userId) return;
    void channel.send({ type: "broadcast", event: eventName, payload: { group_id: groupId, user_id: userId } });
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
    if (!value.trim()) { sendTypingSignal("typing_stopped"); return; }
    const now = Date.now();
    if (now - typingBroadcastAtRef.current > 1100) {
      sendTypingSignal("typing");
      typingBroadcastAtRef.current = now;
    }
    typingStopTimerRef.current = window.setTimeout(() => {
      sendTypingSignal("typing_stopped");
      typingStopTimerRef.current = null;
    }, 1900);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    const client = clientRef.current;

    if (!client || !currentUserId || sending) return;
    if ((!body && attachmentFiles.length === 0) || body.length > 1000) return;

    setSending(true);
    setSendError("");

    const query = pendingAttachmentMessageId
      ? client.from("akiba_group_messages").update({ body: body || ATTACHMENT_ONLY_BODY }).eq("id", pendingAttachmentMessageId).eq("group_id", groupId)
      : editingMessage
        ? client.from("akiba_group_messages").update({ body }).eq("id", editingMessage.id).eq("group_id", groupId)
        : client.from("akiba_group_messages").insert({
            group_id: groupId,
            author_id: currentUserId,
            body: body || ATTACHMENT_ONLY_BODY,
            parent_message_id: replyTarget?.id ?? null,
          });
    const { data, error } = await query
      .select("id,group_id,author_id,body,created_at,parent_message_id,edited_at,deleted_at")
      .single();

    if (error || !data) {
      setSendError(error?.code === "42501"
        ? "You no longer have permission to post in this group."
        : "Your message wasn't sent. Check your connection and try again.");
      setSending(false);
      return;
    }

    try {
      if (!editingMessage && attachmentFiles.length) {
        await uploadGroupChatAttachments(groupId, currentUserId, data.id, attachmentFiles);
      }
      const hydrated = await hydrateMessages([data as MessageRow], currentUserId);
      setMessages((current) => mergeMessages(current, hydrated));
      sendTypingSignal("typing_stopped");
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
      setDraft("");
      setAttachmentFiles([]);
      setReplyTarget(null);
      setEditingMessage(null);
      setPendingAttachmentMessageId(null);
      if (!editingMessage && attachmentFiles.length) {
        setAttachmentRefreshKeys((current) => ({ ...current, [data.id]: (current[data.id] ?? 0) + 1 }));
      }
      wasAtBottomRef.current = true;
      setNewMessagesCount(0);
      requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
    } catch (uploadError) {
      // Keep the same message ID and the selected files so a retry completes
      // this message instead of creating a duplicate conversation entry.
      setPendingAttachmentMessageId(data.id);
      const hydrated = await hydrateMessages([data as MessageRow], currentUserId);
      setMessages((current) => mergeMessages(current, hydrated));
      setSendError(uploadError instanceof Error
        ? "Upload incomplete. Your files are still attached below; press Send to retry without duplicating the message. " + uploadError.message
        : "Upload incomplete. Your files are still attached below; press Send to retry.");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    if (status !== "ready" || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    const cursorKey = latest.created_at + ":" + latest.id;
    let conversationVisible = false;
    const markLatestRead = () => {
      const viewport = messagesViewportRef.current;
      const isAtBottom = Boolean(viewport && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 48);
      if (!conversationVisible || !isAtBottom || document.visibilityState !== "visible" || lastReadCursorRef.current === cursorKey) return;
      const client = clientRef.current;
      if (!client) return;
      lastReadCursorRef.current = cursorKey;
      void client.rpc("akiba_mark_group_chat_read", { p_group_id: groupId, p_message_id: latest.id })
        .then(({ error }) => {
          if (error && lastReadCursorRef.current === cursorKey) lastReadCursorRef.current = null;
        });
    };
    const node = chatContainerRef.current;
    const observer = node && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          conversationVisible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0);
          markLatestRead();
        }, { threshold: 0.01 })
      : null;
    if (node && observer) observer.observe(node);
    const viewport = messagesViewportRef.current;
    const onVisibilityChange = () => markLatestRead();
    viewport?.addEventListener("scroll", markLatestRead, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      observer?.disconnect();
      viewport?.removeEventListener("scroll", markLatestRead);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [groupId, messages, status]);

  useLayoutEffect(() => {
    if (status !== "ready" || messages.length === 0) return;
    const viewport = messagesViewportRef.current;
    if (!viewport) return;

    const pendingRestore = pendingScrollRestoreRef.current;
    if (pendingRestore) {
      viewport.scrollTop = pendingRestore.scrollTop + (viewport.scrollHeight - pendingRestore.scrollHeight);
      pendingScrollRestoreRef.current = null;
      wasAtBottomRef.current = false;
    } else if (!initialScrollDoneRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
      initialScrollDoneRef.current = true;
      wasAtBottomRef.current = true;
    } else if (wasAtBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages, status]);

  useEffect(() => {
    const latest = messages[messages.length - 1];
    if (!latest) return;
    const previousLatestId = latestMessageIdRef.current;
    if (previousLatestId && previousLatestId !== latest.id &&
      latest.author_id !== currentUserIdRef.current && !wasAtBottomRef.current) {
      setNewMessagesCount((count) => count + 1);
    }
    latestMessageIdRef.current = latest.id;
  }, [messages]);

  function handleMessagesScroll() {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    wasAtBottomRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 48;
    if (wasAtBottomRef.current) setNewMessagesCount(0);
  }

  function jumpToLatestMessages() {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    wasAtBottomRef.current = true;
    setNewMessagesCount(0);
    viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
  }

  async function confirmDeleteMessage() {
    const target = deleteTarget;
    const client = clientRef.current;
    if (!target || !client || mutatingMessageId) return;

    setMutatingMessageId(target.id);
    setSendError("");
    try {
      const { data, error } = await client
        .from("akiba_group_messages")
        .update({ body: "[deleted]", deleted_at: new Date().toISOString() })
        .eq("id", target.id)
        .eq("group_id", groupId)
        .select("id,deleted_at")
        .maybeSingle();

      if (error) {
        console.error("Group chat message deletion failed", {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        });
        setSendError(
          error.code === "42501"
            ? "You no longer have permission to delete this message."
            : "The message could not be deleted. Please try again.",
        );
        return;
      }

      if (!data) {
        setSendError("This message is no longer available to delete. Refresh the conversation and try again.");
        return;
      }

      setMessages((current) =>
        current.map((item) =>
          item.id === target.id
            ? { ...item, body: "[deleted]", deleted_at: data.deleted_at ?? new Date().toISOString() }
            : item,
        ),
      );
      setDeleteTarget(null);
    } catch (error) {
      console.error("Unexpected group chat message deletion error", error);
      setSendError("The message could not be deleted. Please try again.");
    } finally {
      setMutatingMessageId(null);
    }
  }

  useEffect(() => {
    if (!deleteTarget) return;
    document.querySelector<HTMLButtonElement>("[data-chat-delete-cancel]")?.focus();
    function handleDialogKeys(event: KeyboardEvent) {
      if (event.key === "Escape" && !mutatingMessageId) {
        setDeleteTarget(null);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.querySelector<HTMLElement>("[role='alertdialog']");
      const controls = dialog?.querySelectorAll<HTMLElement>("button:not(:disabled)");
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", handleDialogKeys);
    return () => {
      window.removeEventListener("keydown", handleDialogKeys);
      if (!document.querySelector("[role='alertdialog']")) deleteTriggerRef.current?.focus();
    };
  }, [deleteTarget, mutatingMessageId]);

  function handleComposerKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  if (status === "loading") {
    return (
      <section className={styles.chatCard} aria-label="Group conversation" aria-busy="true">
        <div className={styles.loadingCard} role="status" aria-live="polite">
          <span className={styles.spinner} aria-hidden="true" />
          <p>Opening your group conversation…</p>
          <div className={styles.chatSkeleton} aria-hidden="true">
            <span /><span /><span /><span /><span />
          </div>
        </div>
      </section>
    );
  }

  if (status === "denied" || status === "error") {
    return (
      <section className={styles.chatCard}>
        <div className={styles.accessCard} role="alert">
          <span className={styles.accessIcon}>!</span>
          <h2>Conversation unavailable</h2>
          <p>{errorMessage}</p>
          {status === "error" && <button type="button" className={styles.retryButton} onClick={retryInitialLoad}>Try again</button>}
        </div>
      </section>
    );
  }

  return (
    <section ref={chatContainerRef} className={styles.chatCard} aria-label="Group conversation">
      <p className={styles.srOnly} aria-live="polite" aria-atomic="true">{newMessagesCount > 0 ? newMessagesCount + (newMessagesCount === 1 ? " new message" : " new messages") + " received." : ""}{sending ? " Sending message." : ""}{loadingOlder ? " Loading earlier messages." : ""}</p>
      <div className={styles.chatHeader}>
        <div>
          <h2>Group chat</h2>
          <p>Only active members of this group can read or send messages.</p>
        </div>
        <div className={styles.chatHeaderActions}>
          <span className={styles.connection} role="status" aria-live="polite">
            <span className={connection === "connected" ? styles.onlineDot : styles.offlineDot} />
            {connection === "connected" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"}
          </span>
          <span className={styles.secureLabel}><span>●</span> Group-only</span>
        </div>
      </div>
      <GroupChatPresence groupId={groupId} currentUserId={currentUserId} />
      <div className={styles.messagesShell}>
      <div ref={messagesViewportRef} className={styles.messages} onScroll={handleMessagesScroll} role="region" aria-label="Messages" aria-busy={loadingOlder}>
        {hasMore && <button type="button" className={styles.olderButton} onClick={() => void loadOlderMessages()} disabled={loadingOlder}>{loadingOlder ? "Loading earlier messages…" : historyError ? "Retry loading earlier messages" : "Load earlier messages"}</button>}
        {historyError && <p className={styles.historyError} role="alert">{historyError}</p>}
        {messages.length === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}>✉</div>
            <h3>Start the conversation</h3>
            <p>Share an update or ask the group a question. Your message will stay here for members to see.</p>
          </div>
        ) : messages.map((message, index) => {
          const previous = messages[index - 1];
          const grouped = isGroupedMessage(previous, message);
          const startsNewDay = !previous || getLocalDayKey(previous.created_at) !== getLocalDayKey(message.created_at);
          const fullTimestamp = formatFullDateTime(message.created_at);

          return (
            <Fragment key={message.id}>
              {startsNewDay && (
                <div className={styles.dateDivider} role="separator" aria-label={formatDayLabel(message.created_at)}>
                  <span>{formatDayLabel(message.created_at)}</span>
                </div>
              )}
              <article id={"message-" + message.id} className={[message.isMine ? styles.messageMine : styles.message, grouped ? styles.messageGrouped : "", highlightedMessageId === message.id ? styles.messageReferenced : ""].filter(Boolean).join(" ")}>
                <div className={styles.messageAvatar} aria-hidden="true">{message.avatarUrl ? <img src={message.avatarUrl} alt="" /> : message.authorName.slice(0, 1).toUpperCase()}</div>
                <div className={styles.messageBody}>
                  {!grouped && (
                    <div className={styles.messageMeta}>
                      <b>{message.isMine ? "You" : message.authorName}</b>
                      <time dateTime={message.created_at} title={fullTimestamp} aria-label={fullTimestamp}>{formatTime(message.created_at)}</time>
                    </div>
                  )}
                  {message.replyPreview && <button type="button" className={styles.replyPreview} onClick={() => message.parent_message_id && jumpToRepliedMessage(message.parent_message_id)}>↪ {message.replyPreview.slice(0, 120)}</button>}
                  {(message.deleted_at || (message.body.trim() && message.body !== ATTACHMENT_ONLY_BODY)) && <p className={message.deleted_at ? styles.deletedMessageText : undefined}>{message.deleted_at ? "This message was deleted" : message.body}</p>}
                  <GroupChatAttachmentList groupId={groupId} messageId={message.id} deleted={Boolean(message.deleted_at)} refreshKey={attachmentRefreshKeys[message.id] ?? 0} />
                  {!message.deleted_at && <GroupChatReactions groupId={groupId} messageId={message.id} currentUserId={currentUserId} refreshKey={reactionRefreshKeys[message.id] ?? 0} />}
                  {message.edited_at && !message.deleted_at && <small className={styles.editedLabel}>Edited</small>}
                  <div className={styles.messageActions}>
                    <button type="button" onClick={() => { setEditingMessage(null); setReplyTarget(message); }}>Reply</button>
                    {!message.deleted_at && message.isMine && <>
                      <button type="button" onClick={() => { setReplyTarget(null); setEditingMessage(message); setDraft(message.body); }}>Edit</button>
                      <button type="button" disabled={mutatingMessageId === message.id} onClick={(event) => { deleteTriggerRef.current = event.currentTarget; setSendError(""); setDeleteTarget(message); }}>Delete</button>
                    </>}
                  </div>
                </div>
              </article>
            </Fragment>
          );
        })}
        {Object.keys(typingUsers).length > 0 && <div className={styles.typingIndicator} aria-live="polite">{formatTypingIndicator(Object.values(typingUsers))}</div>}
        <div ref={messagesEndRef} />
      </div>
      {newMessagesCount > 0 && <button type="button" className={styles.newMessagesButton} onClick={jumpToLatestMessages} aria-label={newMessagesCount + " new messages. Jump to latest."}>{newMessagesCount === 1 ? "1 new message" : newMessagesCount + " new messages"} <span aria-hidden="true">↓</span></button>}
      </div>
      {errorMessage && <p className={styles.inlineError} role="alert">{errorMessage}</p>}
      {sendError && <p className={styles.inlineError} role="alert">{sendError}</p>}
      <form className={styles.composer} onSubmit={sendMessage} aria-busy={sending} aria-describedby="group-chat-composer-help">
        {(replyTarget || editingMessage) && <div className={styles.composerContext}>
          <span>{editingMessage ? "Editing your message" : "Replying to " + (replyTarget?.isMine ? "your message" : replyTarget?.authorName)}</span>
          <p>{editingMessage?.body ?? replyTarget?.body}</p>
          <button type="button" onClick={() => { setReplyTarget(null); setEditingMessage(null); setDraft(""); }} aria-label="Cancel reply or edit">Cancel</button>
        </div>}
        <label className={styles.srOnly} htmlFor="group-chat-message">Write a group message</label>
        <div className={styles.composerRow}>
          <div className={styles.composerInput}>
            <GroupChatAttachmentPicker files={attachmentFiles} onFilesChange={setAttachmentFiles} disabled={sending || Boolean(editingMessage) || status !== "ready"} />
            <textarea id="group-chat-message" value={draft} onChange={(event) => handleDraftChange(event.target.value)} onKeyDown={handleComposerKeyDown} placeholder="Write a message…" maxLength={1000} rows={1} disabled={sending || status !== "ready"} />
          </div>
          <button type="submit" className={styles.sendButton} aria-label={sending ? (editingMessage ? "Saving message" : "Sending message") : (editingMessage ? "Save edit" : "Send message")} title={editingMessage ? "Save edit" : "Send message"} disabled={(!draft.trim() && attachmentFiles.length === 0) || sending || status !== "ready"}>
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" />
            </svg>
          </button>
        </div>
        <div className={styles.composerFooter}>
          <span id="group-chat-composer-help">{draft.length}/1000 · Enter to send, Shift+Enter for a new line</span>
        </div>
      </form>
      <p className={styles.footerNote}>Messages are for group coordination. Contributions and withdrawals are recorded separately.</p>
      {deleteTarget && (
        <div className={styles.dialogBackdrop} onClick={() => { if (!mutatingMessageId) setDeleteTarget(null); }}>
          <section
            className={styles.deleteDialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-message-title"
            aria-describedby="delete-message-description"
            onClick={(event) => event.stopPropagation()}
          >
            <span className={styles.deleteDialogIcon} aria-hidden="true">!</span>
            <h3 id="delete-message-title">Delete this message?</h3>
            <p id="delete-message-description">
              The message will be removed from the conversation for everyone in this group. This action cannot be undone.
            </p>
            <div className={styles.deleteDialogActions}>
              <button type="button" className={styles.deleteCancel} data-chat-delete-cancel disabled={mutatingMessageId === deleteTarget.id} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="button" className={styles.deleteConfirm} disabled={mutatingMessageId === deleteTarget.id} onClick={() => void confirmDeleteMessage()}>
                {mutatingMessageId === deleteTarget.id ? "Deleting…" : "Delete message"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
