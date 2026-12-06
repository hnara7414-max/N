import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Compass,
  Edit3,
  FileText,
  Forward,
  Lock,
  MapPin,
  Mic,
  Palette,
  Paperclip,
  Phone,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  apiFetch,
  ChatMessage,
  ConversationItem,
  formatRelativeTime,
  uploadFiles,
  UserProfile,
} from '../lib/api';
import { decryptMessageText, encryptMessageText } from '../lib/e2ee';
import { SafeImage } from './NLogo';

const EMOJI_QUICK = ['👍', '❤️', '🔥', '😂', '👏', '✨', '🎯', '🚀'];
const STICKERS = [
  { id: 'wave', label: 'Say Hi', symbol: '👋' },
  { id: 'focus', label: 'In Flow', symbol: '⚡' },
  { id: 'celebrate', label: 'Congrats', symbol: '🎉' },
  { id: 'camera', label: 'Shot It', symbol: '📸' },
  { id: 'music', label: 'Listening', symbol: '🎧' },
  { id: 'coffee', label: 'Coffee Break', symbol: '☕' },
];

const CHAT_THEMES: Record<
  string,
  { label: string; ownBubble: string; bgTint: string }
> = {
  obsidian: {
    label: 'Obsidian',
    ownBubble: 'bg-slate-900 dark:bg-white text-white dark:text-slate-950',
    bgTint: 'bg-slate-50/70 dark:bg-[#0B0E15]',
  },
  cobalt: {
    label: 'Cobalt',
    ownBubble: 'bg-blue-600 text-white',
    bgTint: 'bg-blue-50/30 dark:bg-[#090F1C]',
  },
  emerald: {
    label: 'Emerald',
    ownBubble: 'bg-emerald-600 text-white',
    bgTint: 'bg-emerald-50/30 dark:bg-[#081310]',
  },
  amber: {
    label: 'Amber',
    ownBubble: 'bg-amber-600 text-white',
    bgTint: 'bg-amber-50/30 dark:bg-[#141008]',
  },
  rose: {
    label: 'Rose',
    ownBubble: 'bg-rose-600 text-white',
    bgTint: 'bg-rose-50/30 dark:bg-[#150A0E]',
  },
};

interface MessagesViewProps {
  currentUser: UserProfile;
  initialConversationId?: number | null;
  onlineUids: Set<string>;
  wsEvents: { version: number; lastEvent: Record<string, unknown> | null };
  sendWs: (payload: Record<string, unknown>) => void;
  onStartCall: (opts: {
    targetUid: string;
    targetName: string;
    targetAvatar: string;
    conversationId: number;
    callType: 'voice' | 'video' | 'group_video';
  }) => void;
  onToast: (msg: string) => void;
}

export function MessagesView({
  currentUser,
  initialConversationId,
  onlineUids,
  wsEvents,
  sendWs,
  onStartCall,
  onToast,
}: MessagesViewProps) {
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'communities' | 'calls'>('chats');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [communities, setCommunities] = useState<ConversationItem[]>([]);
  const [callHistory, setCallHistory] = useState<
    Array<{
      id: number;
      callType: string;
      status: string;
      durationSeconds: number;
      createdAt: string;
      caller: { displayName: string; username: string; avatarUrl: string } | null;
      callee: { displayName: string; username: string; avatarUrl: string } | null;
    }>
  >([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<number, string>>({});
  const [msgSearch, setMsgSearch] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);

  // Composer state
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [e2eeEnabled, setE2eeEnabled] = useState(true);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showThemePanel, setShowThemePanel] = useState(false);
  const [typingByConv, setTypingByConv] = useState<Record<number, string>>({});
  const [recording, setRecording] = useState(false);

  // New chat / group / forward modals
  const [showNewModal, setShowNewModal] = useState(false);
  const [newIsGroup, setNewIsGroup] = useState(false);
  const [newIsPublic, setNewIsPublic] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<
    Array<{ uid: string; username: string; displayName: string; avatarUrl: string }>
  >([]);
  const [selectedMemberUids, setSelectedMemberUids] = useState<string[]>([]);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);

  const activeConv = conversations.find((c) => c.id === selectedId) || null;
  const activeTheme = CHAT_THEMES[activeConv?.theme || 'obsidian'] || CHAT_THEMES.obsidian;

  const loadConversations = useCallback(async () => {
    try {
      const [chatsRes, commRes, callsRes] = await Promise.all([
        apiFetch<{ conversations: ConversationItem[] }>('/api/conversations'),
        apiFetch<{ conversations: ConversationItem[] }>('/api/conversations?communities=true'),
        apiFetch<{ calls: typeof callHistory }>('/api/calls'),
      ]);
      setConversations(chatsRes.conversations || []);
      setCommunities(commRes.conversations || []);
      setCallHistory(callsRes.calls || []);
      if (!selectedId && chatsRes.conversations?.length > 0) {
        setSelectedId(initialConversationId || chatsRes.conversations[0].id);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load chats.');
    }
  }, [initialConversationId, selectedId, onToast]);

  const loadMessages = useCallback(
    async (convId: number, query = '') => {
      try {
        const res = await apiFetch<{ messages: ChatMessage[] }>(
          `/api/conversations/${convId}/messages${query ? `?q=${encodeURIComponent(query)}` : ''}`
        );
        const list = res.messages || [];
        setMessages(list);

        const nextDecrypted: Record<number, string> = {};
        for (const m of list) {
          if (m.isEncrypted && m.content.startsWith('E2EE::')) {
            nextDecrypted[m.id] = await decryptMessageText(convId, m.content);
          }
        }
        setDecryptedMap(nextDecrypted);

        // Mark latest unread messages as read
        for (const m of list.slice(-5)) {
          if (m.senderUid !== currentUser.uid && !m.readBy.includes(currentUser.uid)) {
            apiFetch(`/api/messages/${m.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ markRead: true }),
            }).catch(() => {});
          }
        }
      } catch {
        setMessages([]);
      }
    },
    [currentUser.uid]
  );

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (initialConversationId) setSelectedId(initialConversationId);
  }, [initialConversationId]);

  useEffect(() => {
    if (selectedId) {
      loadMessages(selectedId, msgSearch);
    }
  }, [selectedId, msgSearch, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // React to incoming WebSocket events
  useEffect(() => {
    const evt = wsEvents.lastEvent;
    if (!evt) return;
    const type = String(evt.type || '');

    if (type === 'message:new') {
      const incoming = evt.message as ChatMessage;
      if (incoming.conversationId === selectedId) {
        setMessages((prev) =>
          prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
        );
        if (incoming.isEncrypted && incoming.content.startsWith('E2EE::')) {
          decryptMessageText(incoming.conversationId, incoming.content).then((plain) =>
            setDecryptedMap((prev) => ({ ...prev, [incoming.id]: plain }))
          );
        }
      }
      loadConversations();
    } else if (type === 'message:updated') {
      const updated = evt.message as ChatMessage;
      if (updated.conversationId === selectedId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
        );
      }
    } else if (type === 'message:deleted') {
      const deletedId = Number(evt.messageId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === deletedId
            ? { ...m, isDeleted: true, content: 'This message was deleted', mediaUrl: '' }
            : m
        )
      );
    } else if (type === 'typing:start') {
      const cid = Number(evt.conversationId);
      setTypingByConv((prev) => ({
        ...prev,
        [cid]: String(evt.displayName || 'Someone'),
      }));
    } else if (type === 'typing:stop') {
      const cid = Number(evt.conversationId);
      setTypingByConv((prev) => {
        const next = { ...prev };
        delete next[cid];
        return next;
      });
    } else if (type === 'conversation:created') {
      loadConversations();
    }
  }, [wsEvents.version, wsEvents.lastEvent, selectedId, loadConversations]);

  const handleTypingChange = (value: string) => {
    setDraft(value);
    if (!selectedId) return;
    sendWs({
      type: 'typing:start',
      conversationId: selectedId,
      displayName: currentUser.displayName,
    });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      sendWs({ type: 'typing:stop', conversationId: selectedId });
    }, 1800);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !draft.trim()) return;

    const text = draft.trim();
    setDraft('');
    sendWs({ type: 'typing:stop', conversationId: selectedId });

    try {
      if (editingMsg) {
        await apiFetch(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: text }),
        });
        setEditingMsg(null);
        return;
      }

      const useE2ee = e2eeEnabled && !activeConv?.isPublic;
      const payloadContent = useE2ee ? await encryptMessageText(selectedId, text) : text;

      await apiFetch(`/api/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: payloadContent,
          messageType: 'text',
          replyToId: replyTo?.id || null,
          isEncrypted: useE2ee,
        }),
      });
      setReplyTo(null);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Message failed.');
    }
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!selectedId || files.length === 0) return;
    e.target.value = '';

    try {
      const uploaded = await uploadFiles(files);
      for (const f of uploaded) {
        await apiFetch(`/api/conversations/${selectedId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            content: f.mediaType === 'file' ? f.fileName : '',
            messageType: f.mediaType,
            mediaUrl: f.url,
            fileName: f.fileName,
          }),
        });
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const toggleVoiceRecording = async () => {
    if (!selectedId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice-note-${Date.now()}.webm`, {
          type: 'audio/webm',
        });
        try {
          const [uploaded] = await uploadFiles([file]);
          await apiFetch(`/api/conversations/${selectedId}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              content: 'Voice note',
              messageType: 'audio',
              mediaUrl: uploaded.url,
              fileName: uploaded.fileName,
            }),
          });
        } catch {
          onToast('Could not send voice note.');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      onToast('Microphone permission is required for voice notes.');
    }
  };

  const handleShareLocation = () => {
    if (!selectedId || !navigator.geolocation) {
      onToast('Geolocation is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        await apiFetch(`/api/conversations/${selectedId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            content: `Live Location: ${lat}, ${lng}`,
            messageType: 'location',
            mediaUrl: `https://maps.google.com/?q=${lat},${lng}`,
          }),
        });
        onToast('Shared live location.');
      },
      () => onToast('Location permission denied.')
    );
  };

  const handleSendSticker = async (sticker: (typeof STICKERS)[number]) => {
    if (!selectedId) return;
    setShowEmojiPicker(false);
    await apiFetch(`/api/conversations/${selectedId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content: `${sticker.symbol} ${sticker.label}`,
        messageType: 'sticker',
      }),
    });
  };

  const handleReaction = async (msgId: number, emoji: string) => {
    await apiFetch(`/api/messages/${msgId}`, {
      method: 'PATCH',
      body: JSON.stringify({ reactionEmoji: emoji }),
    });
  };

  const handlePin = async (msg: ChatMessage) => {
    await apiFetch(`/api/messages/${msg.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPinned: !msg.isPinned }),
    });
  };

  const handleDeleteMsg = async (msgId: number) => {
    await apiFetch(`/api/messages/${msgId}`, { method: 'DELETE' });
  };

  const handleForwardTo = async (targetConvId: number) => {
    if (!forwardMsg) return;
    const contentText = decryptedMap[forwardMsg.id] || forwardMsg.content;
    await apiFetch(`/api/conversations/${targetConvId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content: contentText,
        messageType: forwardMsg.messageType,
        mediaUrl: forwardMsg.mediaUrl,
        fileName: forwardMsg.fileName,
        forwardedFrom: forwardMsg.sender.displayName,
      }),
    });
    setForwardMsg(null);
    onToast('Message forwarded.');
  };

  const updateChatSettings = async (updates: {
    theme?: string;
    disappearingSeconds?: number;
  }) => {
    if (!selectedId) return;
    await apiFetch(`/api/conversations/${selectedId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
    loadConversations();
    onToast('Chat preferences updated.');
  };

  const openNewChatModal = async () => {
    setShowNewModal(true);
    try {
      const res = await apiFetch<{ users: typeof directoryUsers }>('/api/users');
      setDirectoryUsers((res.users || []).filter((u) => u.uid !== currentUser.uid));
    } catch {
      setDirectoryUsers([]);
    }
  };

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIsGroup && selectedMemberUids.length !== 1) {
      onToast('Select one person for a private chat.');
      return;
    }
    try {
      const res = await apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({
          isGroup: newIsGroup,
          isPublic: newIsGroup && newIsPublic,
          title: newTitle.trim(),
          description: newDesc.trim(),
          memberUids: selectedMemberUids,
        }),
      });
      setShowNewModal(false);
      setSelectedMemberUids([]);
      setNewTitle('');
      setNewDesc('');
      await loadConversations();
      setSelectedId(res.conversationId);
      setSidebarTab('chats');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not create chat.');
    }
  };

  const handleJoinCommunity = async (convId: number) => {
    try {
      await apiFetch(`/api/conversations/${convId}/join`, { method: 'POST' });
      await loadConversations();
      setSelectedId(convId);
      setSidebarTab('chats');
      onToast('Joined community.');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not join community.');
    }
  };

  const pinnedMessages = messages.filter((m) => m.isPinned && !m.isDeleted);

  return (
    <div className="max-w-7xl mx-auto h-[calc(100vh-140px)] lg:h-[calc(100vh-48px)] rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
      {/* Left Conversations & Communities Sidebar */}
      <div
        className={`lg:col-span-4 border-r border-slate-200 dark:border-white/10 flex flex-col min-h-0 ${
          selectedId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              Messages
            </h1>
            <button
              type="button"
              onClick={openNewChatModal}
              className="h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Chat
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
            {(
              [
                ['chats', 'Chats'],
                ['communities', 'Communities'],
                ['calls', 'Calls'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSidebarTab(id)}
                className={`h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  sidebarTab === id
                    ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6">
          {sidebarTab === 'chats' &&
            (conversations.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 space-y-3">
                <p>No active conversations yet.</p>
                <button
                  type="button"
                  onClick={openNewChatModal}
                  className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                >
                  Start a direct or group chat
                </button>
              </div>
            ) : (
              conversations.map((conv) => {
                const peerOnline = conv.peer
                  ? onlineUids.has(conv.peer.uid) || conv.peer.online
                  : false;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedId(conv.id)}
                    className={`w-full p-4 flex items-center gap-3 text-left transition-colors ${
                      selectedId === conv.id
                        ? 'bg-blue-600/8 dark:bg-blue-500/12'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <SafeImage
                        src={conv.avatarUrl}
                        alt={conv.title}
                        className="w-11 h-11 rounded-xl object-cover"
                      />
                      {!conv.isGroup && peerOnline && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#11151E]"
                          title="Online"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm text-slate-950 dark:text-white truncate">
                          {conv.title}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {formatRelativeTime(conv.lastMessage?.createdAt || conv.updatedAt)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {typingByConv[conv.id]
                          ? `${typingByConv[conv.id]} is typing...`
                          : conv.lastMessage
                            ? conv.lastMessage.content.startsWith('E2EE::')
                              ? 'Encrypted message'
                              : conv.lastMessage.content || `Sent ${conv.lastMessage.messageType}`
                            : conv.isGroup
                              ? `${conv.members.length} members`
                              : 'Start chatting'}
                      </div>
                    </div>
                  </button>
                );
              })
            ))}

          {sidebarTab === 'communities' &&
            communities.map((comm) => (
              <div key={comm.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <SafeImage
                      src={comm.avatarUrl}
                      alt={comm.title}
                      className="w-11 h-11 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-950 dark:text-white truncate">
                        {comm.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {comm.members.length} members · Public group
                      </div>
                    </div>
                  </div>
                  {comm.isMember ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(comm.id);
                        setSidebarTab('chats');
                      }}
                      className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-white/10 text-xs font-medium shrink-0"
                    >
                      Open
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleJoinCommunity(comm.id)}
                      className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shrink-0"
                    >
                      Join
                    </button>
                  )}
                </div>
                {comm.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{comm.description}</p>
                )}
              </div>
            ))}

          {sidebarTab === 'calls' &&
            (callHistory.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No recent voice or video calls. Start a call from any conversation.
              </div>
            ) : (
              callHistory.map((c) => (
                <div key={c.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-950 dark:text-white truncate">
                      {c.callee?.displayName || c.caller?.displayName || 'Group Call'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.callType} · {c.status} ·{' '}
                      <span className="font-mono">{c.durationSeconds}s</span>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-400">
                    {formatRelativeTime(c.createdAt)}
                  </span>
                </div>
              ))
            ))}
        </div>
      </div>

      {/* Right Active Thread Panel */}
      <div
        className={`lg:col-span-8 flex flex-col min-h-0 ${
          selectedId ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Compass className="w-8 h-8 text-slate-400" />
            <h2 className="font-display text-lg font-semibold">Select a conversation</h2>
            <p className="text-sm text-slate-500 max-w-sm">
              Choose a private chat, group thread, or public community on the left to send
              real-time encrypted messages and place WebRTC calls.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 bg-white dark:bg-[#11151E]">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="lg:hidden h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
                <SafeImage
                  src={activeConv.avatarUrl}
                  alt={activeConv.title}
                  className="w-10 h-10 rounded-xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-display font-semibold text-sm text-slate-950 dark:text-white truncate">
                    {activeConv.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {typingByConv[activeConv.id]
                      ? `${typingByConv[activeConv.id]} is typing...`
                      : activeConv.isGroup
                        ? `${activeConv.members.length} members`
                        : activeConv.peer &&
                            (onlineUids.has(activeConv.peer.uid) || activeConv.peer.online)
                          ? 'Online now'
                          : activeConv.peer?.lastSeenAt
                            ? `Last seen ${formatRelativeTime(activeConv.peer.lastSeenAt)}`
                            : 'Offline'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMsgSearch((s) => !s)}
                  className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                  title="Search messages"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowThemePanel((s) => !s)}
                  className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                  title="Chat theme & disappearing messages"
                >
                  <Palette className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onStartCall({
                      targetUid:
                        activeConv.peer?.uid ||
                        activeConv.members.find((m) => m.uid !== currentUser.uid)?.uid ||
                        currentUser.uid,
                      targetName: activeConv.title,
                      targetAvatar: activeConv.avatarUrl,
                      conversationId: activeConv.id,
                      callType: 'voice',
                    })
                  }
                  className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                  title="Voice call"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onStartCall({
                      targetUid:
                        activeConv.peer?.uid ||
                        activeConv.members.find((m) => m.uid !== currentUser.uid)?.uid ||
                        currentUser.uid,
                      targetName: activeConv.title,
                      targetAvatar: activeConv.avatarUrl,
                      conversationId: activeConv.id,
                      callType: activeConv.isGroup ? 'group_video' : 'video',
                    })
                  }
                  className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-blue-600 dark:text-blue-400 hover:bg-blue-600/10"
                  title={activeConv.isGroup ? 'Group video call' : 'Video call'}
                >
                  <Video className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Optional Search / Theme / Disappearing Bars */}
            {showMsgSearch && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1018]">
                <input
                  type="text"
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Search inside this conversation..."
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            {showThemePanel && (
              <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1018] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Theme:</span>
                  {Object.entries(CHAT_THEMES).map(([key, cfg]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateChatSettings({ theme: key })}
                      className={`px-2.5 py-1 rounded-md border ${
                        activeConv.theme === key
                          ? 'border-blue-600 text-blue-600 dark:text-blue-400 font-medium'
                          : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {cfg.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Disappearing:
                  </span>
                  <select
                    value={activeConv.disappearingSeconds}
                    onChange={(e) =>
                      updateChatSettings({ disappearingSeconds: Number(e.target.value) })
                    }
                    className="h-7 px-2 rounded-md bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10"
                  >
                    <option value={0}>Off</option>
                    <option value={30}>30 seconds</option>
                    <option value={3600}>1 hour</option>
                    <option value={86400}>24 hours</option>
                  </select>
                </div>
              </div>
            )}

            {/* Pinned Message Banner */}
            {pinnedMessages.length > 0 && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-white/10 bg-blue-600/5 text-xs flex items-center gap-2">
                <Pin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate text-slate-700 dark:text-slate-300">
                  <strong>Pinned:</strong>{' '}
                  {decryptedMap[pinnedMessages[pinnedMessages.length - 1].id] ||
                    pinnedMessages[pinnedMessages.length - 1].content}
                </span>
              </div>
            )}

            {/* Messages Timeline */}
            <div className={`flex-1 overflow-y-auto p-4 space-y-3 ${activeTheme.bgTint}`}>
              {messages.map((m) => {
                const isMine = m.senderUid === currentUser.uid;
                const displayText = decryptedMap[m.id] ?? m.content;
                const replied = m.replyToId
                  ? messages.find((x) => x.id === m.replyToId)
                  : null;
                const isReadByPeer = m.readBy.some((u) => u !== m.senderUid);
                const isDelivered = m.deliveredTo.some((u) => u !== m.senderUid);

                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="group max-w-[82%] sm:max-w-[70%] space-y-1">
                      {!isMine && activeConv.isGroup && (
                        <div className="text-[11px] font-medium text-slate-500 px-1">
                          {m.sender.displayName}
                        </div>
                      )}

                      <div
                        className={`rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                          m.isDeleted
                            ? 'bg-slate-200/60 dark:bg-white/5 italic text-slate-500'
                            : isMine
                              ? activeTheme.ownBubble
                              : 'bg-white dark:bg-[#171D2B] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-white/10'
                        }`}
                      >
                        {m.forwardedFrom && !m.isDeleted && (
                          <div className="text-[11px] opacity-75 inline-flex items-center gap-1">
                            <Forward className="w-3 h-3" />
                            Forwarded from {m.forwardedFrom}
                          </div>
                        )}

                        {replied && !m.isDeleted && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-black/10 dark:bg-white/10 text-xs opacity-85 truncate">
                            Replying to {replied.sender.displayName}:{' '}
                            {decryptedMap[replied.id] || replied.content}
                          </div>
                        )}

                        {!m.isDeleted && m.messageType === 'image' && m.mediaUrl && (
                          <SafeImage
                            src={m.mediaUrl}
                            alt={m.fileName || 'Photo'}
                            className="rounded-xl max-h-64 object-cover"
                          />
                        )}
                        {!m.isDeleted && m.messageType === 'video' && m.mediaUrl && (
                          <video
                            src={m.mediaUrl}
                            controls
                            className="rounded-xl max-h-64"
                          />
                        )}
                        {!m.isDeleted && m.messageType === 'audio' && m.mediaUrl && (
                          <audio src={m.mediaUrl} controls className="max-w-full h-9" />
                        )}
                        {!m.isDeleted && m.messageType === 'file' && m.mediaUrl && (
                          <a
                            href={m.mediaUrl}
                            download={m.fileName || 'file'}
                            className="inline-flex items-center gap-2 underline text-xs"
                          >
                            <FileText className="w-4 h-4" />
                            <span>{m.fileName || 'Download attachment'}</span>
                          </a>
                        )}
                        {!m.isDeleted && m.messageType === 'location' && (
                          <a
                            href={m.mediaUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 underline"
                          >
                            <MapPin className="w-4 h-4 shrink-0" />
                            <span>{displayText}</span>
                          </a>
                        )}
                        {m.messageType !== 'location' && displayText && (
                          <p
                            className={
                              m.messageType === 'sticker'
                                ? 'text-2xl py-1'
                                : 'whitespace-pre-wrap break-words leading-relaxed'
                            }
                          >
                            {displayText}
                          </p>
                        )}

                        <div className="flex items-center justify-end gap-1.5 text-[10px] opacity-70 font-mono">
                          {m.isEncrypted && <Lock className="w-2.5 h-2.5" />}
                          {m.isEdited && <span>edited</span>}
                          <span>
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isMine &&
                            (isReadByPeer ? (
                              <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                            ) : isDelivered ? (
                              <CheckCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            ))}
                        </div>
                      </div>

                      {/* Reactions Row */}
                      {Object.keys(m.reactions || {}).length > 0 && (
                        <div className="flex flex-wrap gap-1 px-1">
                          {Object.entries(m.reactions).map(([emoji, uids]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleReaction(m.id, emoji)}
                              className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#171D2B] border border-slate-200 dark:border-white/10 text-xs font-mono"
                            >
                              {emoji} {uids.length}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Hover Message Actions */}
                      {!m.isDeleted && (
                        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1 px-1 text-slate-400">
                          {EMOJI_QUICK.slice(0, 4).map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => handleReaction(m.id, em)}
                              className="text-xs hover:scale-125 transition-transform px-0.5"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setReplyTo(m)}
                            className="p-1 hover:text-slate-900 dark:hover:text-white"
                            title="Reply"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setForwardMsg(m)}
                            className="p-1 hover:text-slate-900 dark:hover:text-white"
                            title="Forward"
                          >
                            <Forward className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePin(m)}
                            className="p-1 hover:text-slate-900 dark:hover:text-white"
                            title={m.isPinned ? 'Unpin' : 'Pin'}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          {isMine && m.messageType === 'text' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(m);
                                setDraft(displayText);
                              }}
                              className="p-1 hover:text-slate-900 dark:hover:text-white"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMsg(m.id)}
                              className="p-1 hover:text-red-500"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Edit Context Strip */}
            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1018] flex items-center justify-between text-xs">
                <span className="truncate text-slate-600 dark:text-slate-300">
                  {editingMsg
                    ? 'Editing message'
                    : `Replying to ${replyTo?.sender.displayName}: ${
                        (replyTo && (decryptedMap[replyTo.id] || replyTo.content)) || ''
                      }`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    setDraft('');
                  }}
                >
                  <X className="w-4 h-4 text-slate-500" />
                </button>
              </div>
            )}

            {/* Emoji & Sticker Tray */}
            {showEmojiPicker && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {EMOJI_QUICK.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setDraft((d) => d + em)}
                      className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-base"
                    >
                      {em}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {STICKERS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSendSticker(s)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-blue-600/10 text-xs flex items-center gap-1.5 shrink-0"
                    >
                      <span className="text-base">{s.symbol}</span>
                      <span>{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Composer Bar */}
            <form
              onSubmit={handleSendMessage}
              className="p-3 border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#11151E] flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleAttachmentUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                title="Attach photo, video, or document"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowEmojiPicker((s) => !s)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                title="Emojis & stickers"
              >
                <Smile className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShareLocation}
                className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-xl items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                title="Share live location"
              >
                <MapPin className="w-4 h-4" />
              </button>
              {!activeConv.isPublic && (
                <button
                  type="button"
                  onClick={() => setE2eeEnabled((v) => !v)}
                  className={`hidden sm:flex min-h-[40px] min-w-[40px] rounded-xl items-center justify-center transition-colors ${
                    e2eeEnabled
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                      : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                  title={e2eeEnabled ? 'End-to-end encryption active' : 'E2EE off'}
                >
                  <Lock className="w-4 h-4" />
                </button>
              )}

              <input
                type="text"
                value={draft}
                onChange={(e) => handleTypingChange(e.target.value)}
                placeholder={
                  e2eeEnabled && !activeConv.isPublic
                    ? 'Write an encrypted message...'
                    : 'Write a message...'
                }
                className="flex-1 h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-white/5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  recording
                    ? 'bg-red-600 text-white'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10'
                }`}
                title={recording ? 'Stop voice note' : 'Record voice note'}
              >
                {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={!draft.trim()}
                className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center justify-center disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </div>

      {/* New Chat / Group / Community Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowNewModal(false)}
        >
          <form
            onSubmit={handleCreateConversation}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">Start Conversation</h3>
              <button type="button" onClick={() => setShowNewModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5">
              <button
                type="button"
                onClick={() => {
                  setNewIsGroup(false);
                  setSelectedMemberUids((prev) => prev.slice(0, 1));
                }}
                className={`h-9 rounded-lg text-xs font-medium ${
                  !newIsGroup
                    ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Direct Message
              </button>
              <button
                type="button"
                onClick={() => setNewIsGroup(true)}
                className={`h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                  newIsGroup
                    ? 'bg-white dark:bg-[#171D2B] text-slate-950 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Group / Community
              </button>
            </div>

            {newIsGroup && (
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Group or community name"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm"
                />
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm"
                />
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newIsPublic}
                    onChange={(e) => setNewIsPublic(e.target.checked)}
                    className="accent-blue-600"
                  />
                  Make discoverable in Public Communities
                </label>
              </div>
            )}

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/6 border border-slate-200 dark:border-white/10 rounded-xl">
              {directoryUsers.map((u) => {
                const picked = selectedMemberUids.includes(u.uid);
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      if (!newIsGroup) {
                        setSelectedMemberUids([u.uid]);
                      } else {
                        setSelectedMemberUids((prev) =>
                          prev.includes(u.uid)
                            ? prev.filter((x) => x !== u.uid)
                            : [...prev, u.uid]
                        );
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left ${
                      picked ? 'bg-blue-600/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SafeImage
                        src={u.avatarUrl}
                        alt={u.displayName}
                        className="w-8 h-8 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{u.displayName}</div>
                        <div className="text-xs text-slate-500 truncate">@{u.username}</div>
                      </div>
                    </div>
                    {picked && <Check className="w-4 h-4 text-blue-600" />}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
            >
              {newIsGroup ? 'Create Group' : 'Start Chat'}
            </button>
          </form>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setForwardMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#11151E] border border-slate-200 dark:border-white/10 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm">Forward to chat</h3>
              <button type="button" onClick={() => setForwardMsg(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleForwardTo(c.id)}
                  className="w-full p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-2.5 text-left text-sm"
                >
                  <SafeImage
                    src={c.avatarUrl}
                    alt={c.title}
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                  <span className="truncate">{c.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
