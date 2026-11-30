import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from './lib/firebase';
import { ApiError, apiRequest, setOnUnauthorized, setSessionToken } from './lib/api';
import {
  enqueueOfflineMutation,
  listOfflineMutations,
  removeOfflineMutation,
} from './lib/offlineQueue';
import { AuthGate } from './components/AuthGate';
import { ChatListPane } from './components/ChatListPane';
import { ChatStreamPane } from './components/ChatStreamPane';
import { InfoDrawer } from './components/InfoDrawer';
import {
  ActiveSessionsModal,
  BotStudioModal,
  DiscoverModal,
  NewConversationModal,
  ProfileModal,
  StoryModal,
} from './components/Modals';
import { CommentsModal } from './components/CommentsModal';
import { CallOverlay, type ActiveCallState } from './components/CallOverlay';
import type {
  ChatFolder,
  ChatMemberItem,
  ChatMessage,
  ChatSummary,
  ForumTopic,
  StoryItem,
  UserProfile,
} from './types';

function createClientMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionJwt, setSessionJwt] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [wallpaper, setWallpaper] = useState<'alpine' | 'botanical' | 'neutral'>('alpine');

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [folders, setFolders] = useState<ChatFolder[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingChats, setLoadingChats] = useState(false);

  const [selectedChatId, setSelectedChatId] = useState<number | null>(null);
  const [messagesByChat, setMessagesByChat] = useState<Record<number, ChatMessage[]>>({});
  const [hasMoreByChat, setHasMoreByChat] = useState<Record<number, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [topics, setTopics] = useState<ForumTopic[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(null);
  const [members, setMembers] = useState<ChatMemberItem[]>([]);

  const [showInfoDrawer, setShowInfoDrawer] = useState(true);
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const [typingByChat, setTypingByChat] = useState<Record<number, string>>({});
  const typingTimeoutsRef = useRef<Record<number, number>>({});

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<
    | null
    | 'profile'
    | 'sessions'
    | 'new_chat'
    | 'discover'
    | 'create_story'
    | 'view_story'
    | 'bots'
  >(null);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [commentRootMessage, setCommentRootMessage] = useState<ChatMessage | null>(null);
  const [commentsByRoot, setCommentsByRoot] = useState<Record<number, ChatMessage[]>>({});

  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [remoteAnswerSdp, setRemoteAnswerSdp] = useState<RTCSessionDescriptionInit | null>(null);
  const [incomingIceQueue, setIncomingIceQueue] = useState<RTCIceCandidateInit[]>([]);

  const pendingDeviceLabelRef = useRef<string>('Web Browser');
  const wsRef = useRef<WebSocket | null>(null);
  const selectedChatIdRef = useRef<number | null>(null);
  selectedChatIdRef.current = selectedChatId;
  const activeCallRef = useRef<ActiveCallState | null>(null);
  activeCallRef.current = activeCall;

  // Apply .dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const handleFullSignOut = useCallback(async () => {
    try {
      if (sessionJwt) {
        await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
      }
      await signOut(auth).catch(() => {});
    } finally {
      wsRef.current?.close();
      wsRef.current = null;
      setSessionToken(null);
      setSessionJwt(null);
      setUser(null);
      setChats([]);
      setMessagesByChat({});
      setSelectedChatId(null);
      setActiveModal(null);
    }
  }, [sessionJwt]);

  useEffect(() => {
    setOnUnauthorized(() => {
      void handleFullSignOut();
    });
    return () => setOnUnauthorized(null);
  }, [handleFullSignOut]);

  const establishBackendSession = useCallback(async (idToken: string, deviceName: string) => {
    const data = await apiRequest<{
      token: string;
      user: UserProfile;
    }>('/api/auth/session', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        deviceName,
        platform: window.innerWidth < 768 ? 'mobile' : 'web',
      }),
    });

    setSessionToken(data.token);
    setSessionJwt(data.token);
    setUser(data.user);
    if (data.user.preferredTheme === 'dark' || data.user.preferredTheme === 'light') {
      setTheme(data.user.preferredTheme);
    }
    if (
      data.user.preferredWallpaper === 'alpine' ||
      data.user.preferredWallpaper === 'botanical' ||
      data.user.preferredWallpaper === 'neutral'
    ) {
      setWallpaper(data.user.preferredWallpaper);
    }
  }, []);

  // Listen to Firebase Auth state changes
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAuthReady(true);
        return;
      }
      if (!sessionJwt) {
        setAuthLoading(true);
        try {
          const idToken = await fbUser.getIdToken();
          await establishBackendSession(idToken, pendingDeviceLabelRef.current);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to establish session.');
        } finally {
          setAuthLoading(false);
          setAuthReady(true);
        }
      } else {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [establishBackendSession, sessionJwt]);

  const handleGoogleSignIn = async (deviceName: string) => {
    pendingDeviceLabelRef.current = deviceName;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      await establishBackendSession(idToken, deviceName);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const refreshChatsAndMeta = useCallback(async () => {
    if (!sessionJwt) return;
    setLoadingChats(true);
    try {
      const [chatsRes, foldersRes, storiesRes] = await Promise.all([
        apiRequest<{ chats: ChatSummary[] }>('/api/chats'),
        apiRequest<{ folders: ChatFolder[] }>('/api/folders'),
        apiRequest<{ stories: StoryItem[] }>('/api/stories'),
      ]);
      setChats(chatsRes.chats);
      setFolders(foldersRes.folders);
      setStories(storiesRes.stories);
      setSelectedChatId((prev) => {
        if (prev && chatsRes.chats.some((c) => c.id === prev)) return prev;
        return chatsRes.chats[0]?.id ?? null;
      });
    } catch (err) {
      console.error('Failed to load workspace metadata:', err);
    } finally {
      setLoadingChats(false);
    }
  }, [sessionJwt]);

  useEffect(() => {
    if (sessionJwt) {
      void refreshChatsAndMeta();
    }
  }, [sessionJwt, refreshChatsAndMeta]);

  const loadChatData = useCallback(
    async (chatId: number, topicId: number | null = null, search = '') => {
      if (!sessionJwt) return;
      setLoadingMessages(true);
      try {
        const params = new URLSearchParams({ limit: '60' });
        if (topicId) params.set('topicId', String(topicId));
        if (search.trim()) params.set('q', search.trim());

        const chatObj = chats.find((c) => c.id === chatId);
        const promises: [
          Promise<{ messages: ChatMessage[]; hasMore: boolean; latestSeq: number }>,
          Promise<{ members: ChatMemberItem[] }>,
          Promise<{ topics: ForumTopic[] }> | null,
        ] = [
          apiRequest(`/api/chats/${chatId}/messages?${params.toString()}`),
          apiRequest(`/api/chats/${chatId}/members`),
          chatObj?.type === 'supergroup' && chatObj.isForumEnabled
            ? apiRequest(`/api/chats/${chatId}/topics`)
            : null,
        ];

        const [msgRes, memRes, topRes] = await Promise.all([
          promises[0],
          promises[1],
          promises[2] ?? Promise.resolve({ topics: [] }),
        ]);

        setMessagesByChat((prev) => ({ ...prev, [chatId]: msgRes.messages }));
        setHasMoreByChat((prev) => ({ ...prev, [chatId]: msgRes.hasMore }));
        setMembers(memRes.members);
        setTopics(topRes.topics);

        if (chatObj?.type === 'channel' && msgRes.messages.length > 0 && !search.trim()) {
          void apiRequest<{ updated: Array<{ id: number; viewsCount: number }> }>(
            `/api/chats/${chatId}/messages/view`,
            {
              method: 'POST',
              body: JSON.stringify({ messageIds: msgRes.messages.map((m) => m.id) }),
            }
          )
            .then((viewRes) => {
              if (!viewRes.updated?.length) return;
              const viewMap = new Map(viewRes.updated.map((u) => [u.id, u.viewsCount]));
              setMessagesByChat((prev) => ({
                ...prev,
                [chatId]: (prev[chatId] || []).map((m) =>
                  viewMap.has(m.id) ? { ...m, viewsCount: viewMap.get(m.id)! } : m
                ),
              }));
            })
            .catch(() => {});
        }

        if (msgRes.latestSeq > 0 && !search.trim()) {
          void apiRequest(`/api/chats/${chatId}/read`, {
            method: 'POST',
            body: JSON.stringify({ seq: msgRes.latestSeq }),
          }).catch(() => {});
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    unreadCount: 0,
                    membership: {
                      ...c.membership,
                      lastReadSeq: Math.max(c.membership.lastReadSeq, msgRes.latestSeq),
                    },
                  }
                : c
            )
          );
        }
      } catch (err) {
        console.error('Failed to load chat data:', err);
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionJwt, chats]
  );

  useEffect(() => {
    if (selectedChatId && sessionJwt) {
      setSelectedTopicId(null);
      void loadChatData(selectedChatId, null, '');
    }
  }, [selectedChatId, sessionJwt]);

  // Delta sync helper on reconnect
  const syncActiveChatDelta = useCallback(
    async (chatId: number) => {
      const existing = messagesByChat[chatId] || [];
      const lastSeq = existing.reduce((max, m) => Math.max(max, m.seq || 0), 0);
      try {
        const res = await apiRequest<{ messages: ChatMessage[] }>(
          `/api/chats/${chatId}/messages?afterSeq=${lastSeq}&limit=100`
        );
        if (res.messages.length > 0) {
          setMessagesByChat((prev) => {
            const current = prev[chatId] || [];
            const seenIds = new Set(current.map((m) => m.id));
            const seenMuts = new Set(current.map((m) => m.clientMutationId).filter(Boolean));
            const merged = [...current];
            for (const incoming of res.messages) {
              if (
                !seenIds.has(incoming.id) &&
                (!incoming.clientMutationId || !seenMuts.has(incoming.clientMutationId))
              ) {
                merged.push(incoming);
              }
            }
            merged.sort((a, b) => a.seq - b.seq);
            return { ...prev, [chatId]: merged };
          });
        }
      } catch {
        // Ignore transient delta errors
      }
    },
    [messagesByChat]
  );

  // Replay offline IndexedDB queue on reconnect
  const flushOfflineQueue = useCallback(async () => {
    if (!sessionJwt || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    const queued = await listOfflineMutations();
    setOfflinePendingCount(queued.length);
    for (const mut of queued) {
      try {
        const res = await apiRequest<{ message: ChatMessage }>(
          `/api/chats/${mut.chatId}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              content: mut.content,
              clientMutationId: mut.clientMutationId,
              topicId: mut.topicId,
              replyToMessageId: mut.replyToMessageId,
              isSilent: mut.isSilent,
              messageType: mut.messageType,
            }),
          }
        );
        await removeOfflineMutation(mut.clientMutationId);
        setMessagesByChat((prev) => {
          const list = prev[mut.chatId] || [];
          return {
            ...prev,
            [mut.chatId]: list
              .map((m) => (m.clientMutationId === mut.clientMutationId ? res.message : m))
              .sort((a, b) => a.seq - b.seq),
          };
        });
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 409) {
          await removeOfflineMutation(mut.clientMutationId);
        }
      }
    }
    const remaining = await listOfflineMutations();
    setOfflinePendingCount(remaining.length);
  }, [sessionJwt]);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      void flushOfflineQueue().then(() => {
        if (selectedChatIdRef.current) {
          void syncActiveChatDelta(selectedChatIdRef.current);
        }
        void refreshChatsAndMeta();
      });
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue, refreshChatsAndMeta, syncActiveChatDelta]);

  // Real-time WebSocket connection with automatic reconnect & multi-device sync
  useEffect(() => {
    if (!sessionJwt) return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?token=${encodeURIComponent(sessionJwt)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        void flushOfflineQueue();
        if (selectedChatIdRef.current) {
          void syncActiveChatDelta(selectedChatIdRef.current);
        }
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const { event, data } = payload;

          if (event === 'session:revoked') {
            void handleFullSignOut();
            return;
          }

          if (event === 'chat:created') {
            void refreshChatsAndMeta();
            return;
          }

          if (event === 'topic:created' && data?.topic) {
            if (data.chatId === selectedChatIdRef.current) {
              setTopics((prev) =>
                prev.some((t) => t.id === data.topic.id) ? prev : [...prev, data.topic]
              );
            }
            return;
          }

          if (event === 'typing:update' && data?.chatId) {
            const cid = Number(data.chatId);
            if (typingTimeoutsRef.current[cid]) {
              window.clearTimeout(typingTimeoutsRef.current[cid]);
            }
            if (data.isTyping) {
              setTypingByChat((prev) => ({ ...prev, [cid]: data.displayName || 'Someone' }));
              typingTimeoutsRef.current[cid] = window.setTimeout(() => {
                setTypingByChat((prev) => {
                  const next = { ...prev };
                  delete next[cid];
                  return next;
                });
              }, 3000);
            } else {
              setTypingByChat((prev) => {
                const next = { ...prev };
                delete next[cid];
                return next;
              });
            }
            return;
          }

          if (event === 'message:created' && data?.message) {
            const incoming: ChatMessage = data.message;
            const cid = Number(data.chatId);

            setMessagesByChat((prev) => {
              const existing = prev[cid] || [];
              if (existing.some((m) => m.id === incoming.id)) return prev;
              const replaced = incoming.clientMutationId
                ? existing.map((m) =>
                    m.clientMutationId === incoming.clientMutationId ? incoming : m
                  )
                : existing;
              const finalArr = replaced.some((m) => m.id === incoming.id)
                ? replaced
                : [...replaced, incoming];
              finalArr.sort((a, b) => a.seq - b.seq);
              return { ...prev, [cid]: finalArr };
            });

            setChats((prev) =>
              prev.map((c) => {
                if (c.id !== cid) return c;
                const isViewing = selectedChatIdRef.current === cid;
                const isOwn = incoming.senderId === user?.id;
                return {
                  ...c,
                  lastMessageSeq: Math.max(c.lastMessageSeq, incoming.seq),
                  updatedAt: incoming.createdAt,
                  unreadCount: isViewing || isOwn ? c.unreadCount : c.unreadCount + 1,
                  lastMessage: {
                    id: incoming.id,
                    seq: incoming.seq,
                    senderId: incoming.senderId,
                    content: incoming.content,
                    messageType: incoming.messageType,
                    deletedForEveryone: incoming.deletedForEveryone,
                    createdAt: incoming.createdAt,
                  },
                };
              })
            );

            if (selectedChatIdRef.current === cid && incoming.senderId !== user?.id) {
              void apiRequest(`/api/chats/${cid}/read`, {
                method: 'POST',
                body: JSON.stringify({ seq: incoming.seq }),
              }).catch(() => {});
            }
            return;
          }

          if ((event === 'message:updated' || event === 'message:deleted') && data?.message) {
            const updated: ChatMessage = data.message;
            const cid = Number(data.chatId);
            setMessagesByChat((prev) => ({
              ...prev,
              [cid]: (prev[cid] || []).map((m) =>
                m.id === updated.id ? { ...m, ...updated } : m
              ),
            }));
            return;
          }

          if (event === 'message:reacted' && data?.messageId) {
            const cid = Number(data.chatId);
            setMessagesByChat((prev) => ({
              ...prev,
              [cid]: (prev[cid] || []).map((m) =>
                m.id === data.messageId ? { ...m, reactions: data.reactions } : m
              ),
            }));
            return;
          }

          if (event === 'chat:read' && data?.chatId) {
            const cid = Number(data.chatId);
            if (data.userId !== user?.id) {
              setChats((prev) =>
                prev.map((c) =>
                  c.id === cid
                    ? { ...c, maxPeerReadSeq: Math.max(c.maxPeerReadSeq, Number(data.lastReadSeq)) }
                    : c
                )
              );
            }
            return;
          }

          if (event === 'chat:pinned' && data?.chatId) {
            const cid = Number(data.chatId);
            setChats((prev) =>
              prev.map((c) =>
                c.id === cid ? { ...c, pinnedMessageId: data.pinnedMessageId ?? null } : c
              )
            );
            return;
          }

          if (event === 'story:created') {
            void apiRequest<{ stories: StoryItem[] }>('/api/stories')
              .then((res) => setStories(res.stories))
              .catch(() => {});
            return;
          }

          if (event === 'comment:created' && data?.comment && data?.rootMessageId) {
            const cid = Number(data.chatId);
            const rootId = Number(data.rootMessageId);
            const comment: ChatMessage = data.comment;
            setCommentsByRoot((prev) => {
              const list = prev[rootId] || [];
              if (list.some((c) => c.id === comment.id)) return prev;
              return { ...prev, [rootId]: [...list, comment] };
            });
            if (comment.senderId !== user?.id) {
              setMessagesByChat((prev) => ({
                ...prev,
                [cid]: (prev[cid] || []).map((m) =>
                  m.id === rootId ? { ...m, commentCount: (m.commentCount || 0) + 1 } : m
                ),
              }));
            }
            return;
          }

          if (event === 'call:offer' && data?.chatId && data?.sdp) {
            if (!activeCallRef.current) {
              setRemoteAnswerSdp(null);
              setIncomingIceQueue([]);
              setActiveCall({
                chatId: Number(data.chatId),
                peerName: data.fromDisplayName || 'Peer',
                peerAvatarUrl: data.fromAvatarUrl || null,
                callType: data.callType === 'video' ? 'video' : 'audio',
                direction: 'incoming',
                status: 'ringing',
                remoteOfferSdp: data.sdp,
              });
            }
            return;
          }

          if (event === 'call:answer' && data?.chatId && data?.sdp) {
            if (activeCallRef.current?.chatId === Number(data.chatId)) {
              setRemoteAnswerSdp(data.sdp);
              setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));
            }
            return;
          }

          if (event === 'call:ice-candidate' && data?.chatId && data?.candidate) {
            if (activeCallRef.current?.chatId === Number(data.chatId)) {
              setIncomingIceQueue((prev) => [...prev, data.candidate]);
            }
            return;
          }

          if ((event === 'call:hangup' || event === 'call:reject') && data?.chatId) {
            if (activeCallRef.current?.chatId === Number(data.chatId)) {
              setActiveCall(null);
              setRemoteAnswerSdp(null);
              setIncomingIceQueue([]);
            }
          }
        } catch {
          // Ignore malformed WS messages
        }
      };

      ws.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (pingTimer) window.clearInterval(pingTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [sessionJwt, user?.id, flushOfflineQueue, handleFullSignOut, refreshChatsAndMeta, syncActiveChatDelta]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId) || null,
    [chats, selectedChatId]
  );

  const activeMessages = useMemo(
    () => (selectedChatId ? messagesByChat[selectedChatId] || [] : []),
    [messagesByChat, selectedChatId]
  );

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (sessionJwt) {
      await apiRequest('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ preferredTheme: next }),
      }).catch(() => {});
    }
  };

  const handleChangeWallpaper = async (wp: 'alpine' | 'botanical' | 'neutral') => {
    setWallpaper(wp);
    if (sessionJwt) {
      await apiRequest('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ preferredWallpaper: wp }),
      }).catch(() => {});
    }
  };

  const handleSendMessage = async (params: {
    content: string;
    replyToMessageId: number | null;
    isSilent: boolean;
    topicId: number | null;
    mediaFileId?: string | null;
    messageType?: string;
  }) => {
    if (!selectedChatId || !user) return;
    const clientMutationId = createClientMutationId();
    const nowIso = new Date().toISOString();
    const msgType = params.messageType || 'text';

    const optimisticMsg: ChatMessage = {
      id: -Date.now(),
      chatId: selectedChatId,
      topicId: params.topicId,
      senderId: user.id,
      viaBotId: null,
      mediaFileId: params.mediaFileId ?? null,
      seq: (activeChat?.lastMessageSeq || 0) + 1000,
      clientMutationId,
      content: params.content,
      messageType: msgType,
      replyToMessageId: params.replyToMessageId,
      threadRootMessageId: null,
      commentCount: 0,
      authorSignature: null,
      inlineKeyboard: null,
      isSilent: params.isSilent,
      isEdited: false,
      editVersion: 1,
      deletedForEveryone: false,
      viewsCount: 1,
      reactions: {},
      expiresAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      sender: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      },
      bot: null,
      media: null,
      pendingOffline: isOffline,
    };

    setMessagesByChat((prev) => ({
      ...prev,
      [selectedChatId]: [...(prev[selectedChatId] || []), optimisticMsg],
    }));

    if (isOffline) {
      await enqueueOfflineMutation({
        clientMutationId,
        chatId: selectedChatId,
        content: params.content,
        topicId: params.topicId,
        replyToMessageId: params.replyToMessageId,
        isSilent: params.isSilent,
        messageType: 'text',
        createdAtIso: nowIso,
      });
      setOfflinePendingCount((c) => c + 1);
      return;
    }

    try {
      const res = await apiRequest<{ message: ChatMessage }>(
        `/api/chats/${selectedChatId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...params,
            clientMutationId,
          }),
        }
      );

      setMessagesByChat((prev) => {
        const list = prev[selectedChatId] || [];
        return {
          ...prev,
          [selectedChatId]: list
            .map((m) => (m.clientMutationId === clientMutationId ? res.message : m))
            .sort((a, b) => a.seq - b.seq),
        };
      });
    } catch (err) {
      if (err instanceof TypeError) {
        // Network drop during request -> queue to IndexedDB outbox
        await enqueueOfflineMutation({
          clientMutationId,
          chatId: selectedChatId,
          content: params.content,
          topicId: params.topicId,
          replyToMessageId: params.replyToMessageId,
          isSilent: params.isSilent,
          messageType: 'text',
          createdAtIso: nowIso,
        });
        setOfflinePendingCount((c) => c + 1);
        return;
      }
      // Roll back optimistic message on validation/slow-mode error
      setMessagesByChat((prev) => ({
        ...prev,
        [selectedChatId]: (prev[selectedChatId] || []).filter(
          (m) => m.clientMutationId !== clientMutationId
        ),
      }));
      throw err;
    }
  };

  const handleEditMessage = async (target: ChatMessage, newContent: string) => {
    if (!selectedChatId) return;
    try {
      const res = await apiRequest<{ message: ChatMessage }>(
        `/api/chats/${selectedChatId}/messages/${target.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            content: newContent,
            expectedEditVersion: target.editVersion,
          }),
        }
      );
      setMessagesByChat((prev) => ({
        ...prev,
        [selectedChatId]: (prev[selectedChatId] || []).map((m) =>
          m.id === target.id ? { ...m, ...res.message } : m
        ),
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.latestData) {
        const serverMsg = err.latestData as ChatMessage;
        setMessagesByChat((prev) => ({
          ...prev,
          [selectedChatId]: (prev[selectedChatId] || []).map((m) =>
            m.id === target.id ? { ...m, ...serverMsg } : m
          ),
        }));
        setConflictNotice(
          'Edit conflict resolved: another device modified this message first. Latest server version restored.'
        );
        return;
      }
      throw err;
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">Initializing TeleCloud...</p>
      </div>
    );
  }

  if (!user || !sessionJwt) {
    return (
      <AuthGate
        onGoogleSignIn={handleGoogleSignIn}
        isLoading={authLoading}
        error={authError}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Pane: Navigation Rail + Folders + Stories + Chat List */}
      <div
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex w-full'
        } md:w-[360px] lg:w-[390px] shrink-0 h-full`}
      >
        <div className="w-full h-full">
          <ChatListPane
            user={user}
            chats={chats}
            folders={folders}
            stories={stories}
            activeFolder={activeFolder}
            onSelectFolder={setActiveFolder}
            selectedChatId={selectedChatId}
            onSelectChat={(cid) => {
              setSelectedChatId(cid);
              setMobileShowChat(true);
            }}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onOpenProfile={() => setActiveModal('profile')}
            onOpenSessions={() => setActiveModal('sessions')}
            onOpenNewChat={() => setActiveModal('new_chat')}
            onOpenDiscover={() => setActiveModal('discover')}
            onOpenBots={() => setActiveModal('bots')}
            onOpenStory={(s) => {
              setActiveStory(s);
              setActiveModal('view_story');
            }}
            onOpenCreateStory={() => setActiveModal('create_story')}
            typingByChat={typingByChat}
            loadingChats={loadingChats}
          />
        </div>
      </div>

      {/* Center Pane: Virtualized Message Stream */}
      <main className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 h-full`}>
        <ChatStreamPane
          currentUser={user}
          chat={activeChat}
          messages={activeMessages}
          topics={topics}
          selectedTopicId={selectedTopicId}
          onSelectTopic={(tid) => {
            setSelectedTopicId(tid);
            if (selectedChatId) {
              void loadChatData(selectedChatId, tid, '');
            }
          }}
          onCreateTopic={async (title) => {
            if (!selectedChatId) return;
            const res = await apiRequest<{ topic: ForumTopic }>(
              `/api/chats/${selectedChatId}/topics`,
              {
                method: 'POST',
                body: JSON.stringify({ title }),
              }
            );
            setTopics((prev) =>
              prev.some((t) => t.id === res.topic.id) ? prev : [...prev, res.topic]
            );
          }}
          hasMoreHistory={Boolean(selectedChatId && hasMoreByChat[selectedChatId])}
          loadingMessages={loadingMessages}
          onLoadEarlier={async () => {
            if (!selectedChatId) return;
            const current = messagesByChat[selectedChatId] || [];
            const oldestSeq = current.reduce((min, m) => Math.min(min, m.seq), Infinity);
            if (!Number.isFinite(oldestSeq)) return;
            const res = await apiRequest<{ messages: ChatMessage[]; hasMore: boolean }>(
              `/api/chats/${selectedChatId}/messages?beforeSeq=${oldestSeq}&limit=60`
            );
            setMessagesByChat((prev) => ({
              ...prev,
              [selectedChatId]: [...res.messages, ...(prev[selectedChatId] || [])],
            }));
            setHasMoreByChat((prev) => ({ ...prev, [selectedChatId]: res.hasMore }));
          }}
          onSendMessage={handleSendMessage}
          onEditMessage={handleEditMessage}
          onDeleteMessage={async (msg) => {
            if (!selectedChatId) return;
            const res = await apiRequest<{ message: ChatMessage }>(
              `/api/chats/${selectedChatId}/messages/${msg.id}`,
              { method: 'DELETE' }
            );
            setMessagesByChat((prev) => ({
              ...prev,
              [selectedChatId]: (prev[selectedChatId] || []).map((m) =>
                m.id === msg.id ? { ...m, ...res.message } : m
              ),
            }));
          }}
          onReactMessage={async (messageId, emoji) => {
            if (!selectedChatId) return;
            const res = await apiRequest<{ message: ChatMessage }>(
              `/api/chats/${selectedChatId}/messages/${messageId}/react`,
              {
                method: 'POST',
                body: JSON.stringify({ emoji }),
              }
            );
            setMessagesByChat((prev) => ({
              ...prev,
              [selectedChatId]: (prev[selectedChatId] || []).map((m) =>
                m.id === messageId ? { ...m, reactions: res.message.reactions } : m
              ),
            }));
          }}
          onPinMessage={async (messageId) => {
            if (!selectedChatId) return;
            await apiRequest(`/api/chats/${selectedChatId}/pin`, {
              method: 'POST',
              body: JSON.stringify({ messageId }),
            });
            setChats((prev) =>
              prev.map((c) =>
                c.id === selectedChatId ? { ...c, pinnedMessageId: messageId } : c
              )
            );
          }}
          onOpenComments={(msg) => setCommentRootMessage(msg)}
          onBotCallback={async (messageId, callbackData) => {
            if (!selectedChatId) return;
            const res = await apiRequest<{ message: ChatMessage | null }>(
              `/api/chats/${selectedChatId}/messages/${messageId}/callback`,
              {
                method: 'POST',
                body: JSON.stringify({ callbackData }),
              }
            );
            const botReply = res.message;
            if (botReply) {
              setMessagesByChat((prev) => {
                const list = prev[selectedChatId] || [];
                if (list.some((m) => m.id === botReply.id)) return prev;
                return {
                  ...prev,
                  [selectedChatId]: [...list, botReply].sort((a, b) => a.seq - b.seq),
                };
              });
            }
          }}
          onStartCall={(callType) => {
            if (!activeChat) return;
            setRemoteAnswerSdp(null);
            setIncomingIceQueue([]);
            setActiveCall({
              chatId: activeChat.id,
              peerName: activeChat.title,
              peerAvatarUrl: activeChat.avatarUrl,
              callType,
              direction: 'outgoing',
              status: 'connecting',
            });
          }}
          onSearchMessages={async (q) => {
            if (selectedChatId) {
              await loadChatData(selectedChatId, selectedTopicId, q);
            }
          }}
          onTypingChange={(isTyping) => {
            if (
              selectedChatId &&
              wsRef.current &&
              wsRef.current.readyState === WebSocket.OPEN
            ) {
              wsRef.current.send(
                JSON.stringify({
                  event: 'typing:update',
                  data: { chatId: selectedChatId, isTyping },
                })
              );
            }
          }}
          typingUserLabel={selectedChatId ? typingByChat[selectedChatId] : undefined}
          wallpaper={wallpaper}
          showInfoDrawer={showInfoDrawer}
          onToggleInfoDrawer={() => setShowInfoDrawer((s) => !s)}
          onBackMobile={() => setMobileShowChat(false)}
          isOffline={isOffline}
          offlinePendingCount={offlinePendingCount}
          conflictNotice={conflictNotice}
          onDismissConflict={() => setConflictNotice(null)}
        />
      </main>

      {/* Right Pane: Info & Member Roster Drawer */}
      {showInfoDrawer && activeChat && (
        <div className="hidden lg:flex h-full">
          <InfoDrawer
            chat={activeChat}
            members={members}
            wallpaper={wallpaper}
            onChangeWallpaper={handleChangeWallpaper}
            onUpdateChatSettings={async (patch) => {
              await apiRequest(`/api/chats/${activeChat.id}/settings`, {
                method: 'PATCH',
                body: JSON.stringify(patch),
              });
              await refreshChatsAndMeta();
            }}
            onUpdateMemberRole={async (targetUserId, patch) => {
              await apiRequest(`/api/chats/${activeChat.id}/members/${targetUserId}`, {
                method: 'PATCH',
                body: JSON.stringify(patch),
              });
              const memRes = await apiRequest<{ members: ChatMemberItem[] }>(
                `/api/chats/${activeChat.id}/members`
              );
              setMembers(memRes.members);
            }}
            onClose={() => setShowInfoDrawer(false)}
          />
        </div>
      )}

      {/* Workspace Modals */}
      {activeModal === 'profile' && (
        <ProfileModal
          user={user}
          onSave={async (patch) => {
            const res = await apiRequest<{ user: UserProfile }>('/api/me', {
              method: 'PATCH',
              body: JSON.stringify(patch),
            });
            setUser(res.user);
          }}
          onSignOut={handleFullSignOut}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'sessions' && (
        <ActiveSessionsModal onClose={() => setActiveModal(null)} />
      )}

      {activeModal === 'new_chat' && (
        <NewConversationModal
          onCreated={async (chatId) => {
            await refreshChatsAndMeta();
            setSelectedChatId(chatId);
            setMobileShowChat(true);
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'discover' && (
        <DiscoverModal
          onJoined={async (chatId) => {
            await refreshChatsAndMeta();
            setSelectedChatId(chatId);
            setMobileShowChat(true);
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'bots' && (
        <BotStudioModal
          onOpenBotChat={async (chatId) => {
            await refreshChatsAndMeta();
            setSelectedChatId(chatId);
            setMobileShowChat(true);
          }}
          onClose={() => setActiveModal(null)}
        />
      )}

      {(activeModal === 'create_story' || activeModal === 'view_story') && (
        <StoryModal
          mode={activeModal === 'create_story' ? 'create' : 'view'}
          story={activeStory}
          onCreated={refreshChatsAndMeta}
          onClose={() => {
            setActiveModal(null);
            setActiveStory(null);
          }}
        />
      )}

      {commentRootMessage && selectedChatId && (
        <CommentsModal
          chatId={selectedChatId}
          rootMessage={commentRootMessage}
          comments={commentsByRoot[commentRootMessage.id] || []}
          onSetComments={(items) =>
            setCommentsByRoot((prev) => ({ ...prev, [commentRootMessage.id]: items }))
          }
          onCommentAdded={(rootId) => {
            setMessagesByChat((prev) => ({
              ...prev,
              [selectedChatId]: (prev[selectedChatId] || []).map((m) =>
                m.id === rootId ? { ...m, commentCount: (m.commentCount || 0) + 1 } : m
              ),
            }));
          }}
          onClose={() => setCommentRootMessage(null)}
        />
      )}

      {activeCall && (
        <CallOverlay
          call={activeCall}
          ws={wsRef.current}
          incomingIceQueue={incomingIceQueue}
          remoteAnswerSdp={remoteAnswerSdp}
          onAcceptIncoming={() =>
            setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev))
          }
          onClearSignals={() => {
            setRemoteAnswerSdp(null);
            setIncomingIceQueue([]);
          }}
          onEnd={() => {
            setActiveCall(null);
            setRemoteAnswerSdp(null);
            setIncomingIceQueue([]);
          }}
        />
      )}
    </div>
  );
}
