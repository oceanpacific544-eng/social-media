import { useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  Download,
  Eye,
  FileText,
  Hash,
  Info,
  Lock,
  MessageCircle,
  Mic,
  PanelRightOpen,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { uploadFileInChunks } from '../lib/chunkedUpload';
import { Avatar, ChatTypeIcon } from './Avatar';
import type { ChatMessage, ChatSummary, ForumTopic, UserProfile } from '../types';

const WALLPAPER_PATHS: Record<string, string | null> = {
  alpine: '/src/assets/images/wallpaper_alpine_mist_1796050676293.jpg',
  botanical: '/src/assets/images/wallpaper_botanical_sage_1796050675926.jpg',
  neutral: null,
};

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '👏', '⚡'];

interface ChatStreamPaneProps {
  currentUser: UserProfile;
  chat: ChatSummary | null;
  messages: ChatMessage[];
  topics: ForumTopic[];
  selectedTopicId: number | null;
  onSelectTopic: (topicId: number | null) => void;
  onCreateTopic: (title: string) => Promise<void>;
  hasMoreHistory: boolean;
  loadingMessages: boolean;
  onLoadEarlier: () => Promise<void>;
  onSendMessage: (params: {
    content: string;
    replyToMessageId: number | null;
    isSilent: boolean;
    topicId: number | null;
    mediaFileId?: string | null;
    messageType?: string;
  }) => Promise<void>;
  onEditMessage: (message: ChatMessage, newContent: string) => Promise<void>;
  onDeleteMessage: (message: ChatMessage) => Promise<void>;
  onReactMessage: (messageId: number, emoji: string) => Promise<void>;
  onPinMessage: (messageId: number | null) => Promise<void>;
  onOpenComments: (message: ChatMessage) => void;
  onBotCallback: (messageId: number, callbackData: string) => Promise<void>;
  onStartCall: (callType: 'audio' | 'video') => void;
  onSearchMessages: (query: string) => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  typingUserLabel?: string;
  wallpaper: 'alpine' | 'botanical' | 'neutral';
  showInfoDrawer: boolean;
  onToggleInfoDrawer: () => void;
  onBackMobile?: () => void;
  isOffline: boolean;
  offlinePendingCount: number;
  conflictNotice: string | null;
  onDismissConflict: () => void;
}

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatStreamPane({
  currentUser,
  chat,
  messages,
  topics,
  selectedTopicId,
  onSelectTopic,
  onCreateTopic,
  hasMoreHistory,
  loadingMessages,
  onLoadEarlier,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onPinMessage,
  onOpenComments,
  onBotCallback,
  onStartCall,
  onSearchMessages,
  onTypingChange,
  typingUserLabel,
  wallpaper,
  showInfoDrawer,
  onToggleInfoDrawer,
  onBackMobile,
  isOffline,
  offlinePendingCount,
  conflictNotice,
  onDismissConflict,
}: ChatStreamPaneProps) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const voiceSamplesRef = useRef<number[]>([]);
  const recordIntervalRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  const [composerText, setComposerText] = useState('');
  const [isSilent, setIsSilent] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [newTopicOpen, setNewTopicOpen] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const typingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setReplyTo(null);
    setEditingMsg(null);
    setComposerText('');
    setSearchOpen(false);
    setInChatQuery('');
    setSendError(null);
    setUploadProgress(null);
  }, [chat?.id]);

  const messageById = useMemo(() => {
    const map = new Map<number, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const pinnedMessage = useMemo(() => {
    if (!chat?.pinnedMessageId) return null;
    return messageById.get(chat.pinnedMessageId) || null;
  }, [chat?.pinnedMessageId, messageById]);

  if (!chat) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-8 text-center">
        <div className="max-w-sm">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Select a conversation
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            Choose a cloud chat, supergroup, broadcast channel, bot, or Saved Messages from the
            left sidebar to start messaging in real time.
          </p>
        </div>
      </div>
    );
  }

  const wallpaperUrl = WALLPAPER_PATHS[wallpaper];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed) return;
    setSendError(null);

    try {
      if (editingMsg) {
        const target = editingMsg;
        setEditingMsg(null);
        setComposerText('');
        await onEditMessage(target, trimmed);
      } else {
        setComposerText('');
        const targetReply = replyTo?.id ?? null;
        setReplyTo(null);
        onTypingChange(false);
        await onSendMessage({
          content: trimmed,
          replyToMessageId: targetReply,
          isSilent,
          topicId: selectedTopicId,
        });
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to deliver message.');
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!chat) return;
    setSendError(null);
    setUploadProgress(5);
    try {
      const uploaded = await uploadFileInChunks({
        chatId: chat.id,
        file,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        onProgress: (pct) => setUploadProgress(pct),
      });
      setUploadProgress(null);
      await onSendMessage({
        content: composerText.trim() || file.name,
        replyToMessageId: replyTo?.id ?? null,
        isSilent,
        topicId: selectedTopicId,
        mediaFileId: uploaded.id,
        messageType: file.type.startsWith('image/') ? 'image' : 'file',
      });
      setComposerText('');
      setReplyTo(null);
    } catch (err) {
      setUploadProgress(null);
      setSendError(err instanceof Error ? err.message : 'Chunked upload failed.');
    }
  };

  const startVoiceRecording = async () => {
    setSendError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      voiceSamplesRef.current = [];
      recordStartRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecording(true);

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      recordIntervalRef.current = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000));
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        voiceSamplesRef.current.push(Math.min(100, Math.max(12, Math.round((avg / 255) * 100))));
      }, 200);

      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) recordedChunksRef.current.push(evt.data);
      };

      recorder.onstop = async () => {
        if (recordIntervalRef.current) window.clearInterval(recordIntervalRef.current);
        stream.getTracks().forEach((t) => t.stop());
        void audioCtx.close().catch(() => {});
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const duration = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        setIsRecording(false);
        if (blob.size < 200) return;

        try {
          setUploadProgress(10);
          const waveform = voiceSamplesRef.current.slice(-32);
          const uploaded = await uploadFileInChunks({
            chatId: chat.id,
            file: blob,
            fileName: `voice-note-${Date.now()}.webm`,
            mimeType: blob.type || 'audio/webm',
            durationSeconds: duration,
            waveform: waveform.length > 0 ? waveform : [24, 52, 78, 44, 65, 38, 70, 30],
            onProgress: (pct) => setUploadProgress(pct),
          });
          setUploadProgress(null);
          await onSendMessage({
            content: `Voice message (${duration}s)`,
            replyToMessageId: replyTo?.id ?? null,
            isSilent,
            topicId: selectedTopicId,
            mediaFileId: uploaded.id,
            messageType: 'voice',
          });
          setReplyTo(null);
        } catch (err) {
          setUploadProgress(null);
          setSendError(err instanceof Error ? err.message : 'Voice note upload failed.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
    } catch {
      setIsRecording(false);
      setSendError('Microphone permission is required to record voice notes.');
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleInputChange = (val: string) => {
    setComposerText(val);
    if (!editingMsg && val.trim().length > 0) {
      onTypingChange(true);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        onTypingChange(false);
      }, 2200);
    } else {
      onTypingChange(false);
    }
  };

  const subtitleText = (() => {
    if (typingUserLabel) return `${typingUserLabel} is typing...`;
    if (chat.type === 'saved') return 'Personal encrypted cloud storage';
    if (chat.type === 'bot') return 'Bot API · Webhook & Inline Commands';
    if (chat.type === 'secret') {
      return `End-to-end secret chat · ${chat.selfDestructSeconds}s self-destruct`;
    }
    if (chat.type === 'channel') {
      return `${chat.memberCount} subscriber${chat.memberCount === 1 ? '' : 's'}${chat.username ? ` · @${chat.username}` : ''}`;
    }
    if (chat.type === 'supergroup') {
      const slowStr = chat.slowModeSeconds > 0 ? ` · ${chat.slowModeSeconds}s slow mode` : '';
      return `${chat.memberCount} member${chat.memberCount === 1 ? '' : 's'}${slowStr}`;
    }
    if (chat.peerUser?.isOnline) return 'online';
    if (chat.peerUser?.lastSeenAt) {
      return `last seen ${new Date(chat.peerUser.lastSeenAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    }
    return 'cloud chat';
  })();

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-50 dark:bg-slate-950 relative">
      {/* Top Chat Header */}
      <header className="px-4 md:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="md:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <Avatar
            name={chat.title}
            src={chat.avatarUrl}
            type={chat.type}
            size="sm"
            isOnline={Boolean(chat.peerUser?.isOnline)}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <ChatTypeIcon type={chat.type} />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {chat.title}
              </h2>
            </div>
            <p
              className={`text-xs truncate ${
                typingUserLabel || chat.peerUser?.isOnline
                  ? 'text-sky-600 dark:text-sky-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {subtitleText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(chat.type === 'direct' || chat.type === 'secret') && (
            <>
              <button
                type="button"
                onClick={() => onStartCall('audio')}
                title="Start WebRTC Voice Call"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Phone className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall('video')}
                title="Start WebRTC Video Call"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Video className="h-4 w-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) {
                setInChatQuery('');
                onSearchMessages('');
              }
            }}
            aria-label="Search in conversation"
            className={`p-2 rounded-lg transition-colors ${
              searchOpen
                ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleInfoDrawer}
            aria-label="Toggle info drawer"
            className={`p-2 rounded-lg transition-colors ${
              showInfoDrawer
                ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {showInfoDrawer ? (
              <Info className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* In-Chat Full-Text Search Bar */}
      {searchOpen && (
        <div className="px-4 md:px-6 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 z-10">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={inChatQuery}
            onChange={(e) => {
              setInChatQuery(e.target.value);
              onSearchMessages(e.target.value);
            }}
            placeholder="Filter messages in this conversation..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {inChatQuery && (
            <button
              type="button"
              onClick={() => {
                setInChatQuery('');
                onSearchMessages('');
              }}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Supergroup Forum Topics Bar */}
      {chat.type === 'supergroup' && chat.isForumEnabled && (
        <div className="px-4 md:px-6 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto z-10">
          <button
            type="button"
            onClick={() => onSelectTopic(null)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              selectedTopicId === null
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All Topics
          </button>
          {topics.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTopic(t.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                selectedTopicId === t.id
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Hash className="h-3 w-3" />
              <span>{t.title}</span>
            </button>
          ))}
          {chat.membership.canPost && (
            <button
              type="button"
              onClick={() => setNewTopicOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Topic</span>
            </button>
          )}
        </div>
      )}

      {newTopicOpen && (
        <div className="px-4 md:px-6 py-2 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center gap-2 z-10">
          <input
            type="text"
            value={newTopicTitle}
            onChange={(e) => setNewTopicTitle(e.target.value)}
            placeholder="New forum topic title..."
            className="flex-1 px-3 py-1.5 text-xs rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newTopicTitle.trim()) return;
              await onCreateTopic(newTopicTitle.trim());
              setNewTopicTitle('');
              setNewTopicOpen(false);
            }}
            className="px-3 py-1.5 rounded-md bg-sky-600 text-white text-xs font-semibold"
          >
            Create
          </button>
        </div>
      )}

      {/* Pinned Message Banner */}
      {pinnedMessage && (
        <div className="px-4 md:px-6 py-2 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <Pin className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                Pinned message
              </p>
              <p className="text-xs text-slate-700 dark:text-slate-300 truncate">
                {pinnedMessage.content}
              </p>
            </div>
          </div>
          {(chat.membership.canPin || chat.type === 'direct' || chat.type === 'saved') && (
            <button
              type="button"
              onClick={() => onPinMessage(null)}
              aria-label="Unpin message"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Offline / Conflict Notice Banners */}
      {(isOffline || offlinePendingCount > 0) && (
        <div className="px-4 md:px-6 py-2 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isOffline
                ? 'Offline mode active. Messages are queued locally and will sync automatically on reconnect.'
                : `Synchronizing ${offlinePendingCount} queued offline message(s)...`}
            </span>
          </div>
        </div>
      )}

      {conflictNotice && (
        <div className="px-4 md:px-6 py-2 bg-sky-50 dark:bg-sky-950/70 border-b border-sky-200 dark:border-sky-800 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2 text-xs text-sky-800 dark:text-sky-200">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{conflictNotice}</span>
          </div>
          <button
            type="button"
            onClick={onDismissConflict}
            className="text-xs font-medium text-sky-700 dark:text-sky-300 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Virtualized Message Stream with Wallpaper Backdrop */}
      <div className="flex-1 min-h-0 relative">
        {wallpaperUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <img
              src={wallpaperUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover opacity-35 dark:opacity-20"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-50/40 via-transparent to-slate-50/60 dark:from-slate-950/70 dark:via-slate-950/50 dark:to-slate-950/80" />
          </div>
        )}

        <div className="relative h-full z-[1]">
          {loadingMessages && messages.length === 0 ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`h-14 w-64 rounded-xl bg-white/80 dark:bg-slate-900/80 animate-pulse ${
                    idx % 2 === 0 ? 'ml-auto' : ''
                  }`}
                />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex items-center justify-center p-6">
              <div className="px-5 py-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-center max-w-xs">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No messages here yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Send the first message below to start syncing across devices.
                </p>
              </div>
            </div>
          ) : (
            <Virtuoso
              ref={virtuosoRef}
              data={messages}
              initialTopMostItemIndex={Math.max(0, messages.length - 1)}
              followOutput="smooth"
              computeItemKey={(_index, item) => item.clientMutationId || `msg-${item.id}`}
              components={{
                Header: () =>
                  hasMoreHistory ? (
                    <div className="py-3 flex justify-center">
                      <button
                        type="button"
                        onClick={onLoadEarlier}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        Load earlier messages
                      </button>
                    </div>
                  ) : (
                    <div className="h-3" />
                  ),
                Footer: () => <div className="h-4" />,
              }}
              itemContent={(_index, msg) => {
                if (msg.messageType === 'system') {
                  return (
                    <div className="px-4 py-1.5 flex justify-center">
                      <span className="px-3 py-1 rounded-lg bg-white/85 dark:bg-slate-900/85 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 text-center">
                        {msg.content}
                      </span>
                    </div>
                  );
                }

                const isOwn = msg.senderId === currentUser.id && !msg.viaBotId;
                const replyTarget = msg.replyToMessageId
                  ? messageById.get(msg.replyToMessageId)
                  : null;
                const isReadByPeer = msg.seq > 0 && msg.seq <= chat.maxPeerReadSeq;
                const reactionEntries = Object.entries(msg.reactions || {}).filter(
                  ([, userIds]) => userIds.length > 0
                );

                return (
                  <div
                    className={`px-4 md:px-6 py-1 flex ${isOwn ? 'justify-end' : 'justify-start'} group`}
                  >
                    <div
                      className={`max-w-[82%] md:max-w-[68%] rounded-xl px-3.5 py-2.5 border transition-colors ${
                        isOwn
                          ? 'bg-sky-600 text-white border-sky-700/30 dark:bg-sky-700 dark:border-sky-600/40'
                          : 'bg-white text-slate-900 border-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-800'
                      } ${msg.deletedForEveryone ? 'opacity-70 italic' : ''}`}
                    >
                      {/* Group / Bot Sender Label */}
                      {!isOwn && (msg.bot || ((chat.type === 'supergroup' || chat.type === 'channel') && msg.sender)) && (
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
                          <span>
                            {msg.bot ? msg.bot.displayName : msg.sender?.displayName}
                          </span>
                          {(msg.bot?.username || msg.sender?.username) && (
                            <span className="font-normal text-slate-400">
                              @{msg.bot ? msg.bot.username : msg.sender?.username}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Reply Quote Block */}
                      {replyTarget && (
                        <div
                          className={`mb-1.5 px-2.5 py-1 rounded-md text-xs ${
                            isOwn
                              ? 'bg-sky-700/60 text-sky-100'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <p className="font-semibold truncate">
                            {replyTarget.sender?.displayName || 'Message'}
                          </p>
                          <p className="truncate opacity-90">{replyTarget.content}</p>
                        </div>
                      )}

                      {/* Media Attachments (Image, Voice Note Waveform, or File) */}
                      {msg.media && !msg.deletedForEveryone && (
                        <div className="mb-2">
                          {msg.media.mimeType.startsWith('image/') ? (
                            <img
                              src={msg.media.url}
                              alt={msg.media.fileName}
                              referrerPolicy="no-referrer"
                              className="max-h-72 rounded-lg object-cover border border-black/10"
                            />
                          ) : msg.messageType === 'voice' ||
                            msg.media.mimeType.startsWith('audio/') ? (
                            <div
                              className={`p-2.5 rounded-lg space-y-2 ${
                                isOwn ? 'bg-sky-700/60' : 'bg-slate-100 dark:bg-slate-800'
                              }`}
                            >
                              {msg.media.waveform && msg.media.waveform.length > 0 && (
                                <div className="flex items-end gap-0.5 h-6">
                                  {msg.media.waveform.map((bar, bIdx) => (
                                    <span
                                      key={bIdx}
                                      style={{ height: `${Math.max(15, bar)}%` }}
                                      className={`w-1 rounded-full ${
                                        isOwn ? 'bg-white/80' : 'bg-sky-500'
                                      }`}
                                    />
                                  ))}
                                </div>
                              )}
                              <audio
                                controls
                                preload="metadata"
                                src={msg.media.url}
                                className="h-8 w-56 max-w-full"
                              />
                            </div>
                          ) : (
                            <a
                              href={msg.media.url}
                              target="_blank"
                              rel="noreferrer"
                              className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border ${
                                isOwn
                                  ? 'bg-sky-700/50 border-sky-500/40 text-white'
                                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="h-4 w-4 shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">
                                    {msg.media.fileName}
                                  </p>
                                  <p className="text-[11px] font-mono opacity-80">
                                    {formatBytes(msg.media.totalSize)}
                                  </p>
                                </div>
                              </div>
                              <Download className="h-4 w-4 shrink-0" />
                            </a>
                          )}
                        </div>
                      )}

                      {/* Message Content */}
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>

                      {/* Bot Inline Keyboard Buttons */}
                      {msg.inlineKeyboard && msg.inlineKeyboard.length > 0 && (
                        <div className="mt-2.5 space-y-1.5">
                          {msg.inlineKeyboard.map((row, rIdx) => (
                            <div key={rIdx} className="flex flex-wrap gap-1.5">
                              {row.map((btn, bIdx) => (
                                <button
                                  key={bIdx}
                                  type="button"
                                  onClick={() => void onBotCallback(msg.id, btn.callbackData)}
                                  className="flex-1 min-w-[90px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-sky-700 dark:text-sky-300 border border-slate-200 dark:border-slate-700 transition-colors"
                                >
                                  {btn.text}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Reaction Buttons */}
                      {reactionEntries.length > 0 && !msg.deletedForEveryone && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {reactionEntries.map(([emoji, userIds]) => {
                            const reactedByMe = userIds.includes(currentUser.id);
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => onReactMessage(msg.id, emoji)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-mono tabular-nums transition-colors ${
                                  isOwn
                                    ? reactedByMe
                                      ? 'bg-white text-sky-700'
                                      : 'bg-sky-700/70 text-white hover:bg-sky-700'
                                    : reactedByMe
                                      ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300'
                                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                              >
                                <span>{emoji}</span>
                                <span>{userIds.length}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Channel Comment Thread Action Bar */}
                      {chat.type === 'channel' && !msg.deletedForEveryone && (
                        <div
                          className={`mt-2 pt-2 border-t flex items-center justify-between gap-4 ${
                            isOwn
                              ? 'border-sky-500/40'
                              : 'border-slate-100 dark:border-slate-800'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenComments(msg)}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              isOwn
                                ? 'text-sky-100 hover:text-white'
                                : 'text-sky-600 dark:text-sky-400 hover:underline'
                            }`}
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>
                              Comments{msg.commentCount > 0 ? ` (${msg.commentCount})` : ''}
                            </span>
                          </button>

                          {msg.authorSignature && (
                            <span className="text-[11px] opacity-80 truncate">
                              — {msg.authorSignature}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Footer Metadata + Hover Actions */}
                      <div className="mt-1.5 flex items-center justify-between gap-4">
                        {!msg.deletedForEveryone && !msg.pendingOffline ? (
                          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1">
                            {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => onReactMessage(msg.id, emoji)}
                                className={`text-xs px-1 rounded hover:scale-110 transition-transform ${
                                  isOwn
                                    ? 'hover:bg-sky-700'
                                    : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              title="Reply"
                              onClick={() => {
                                setEditingMsg(null);
                                setReplyTo(msg);
                              }}
                              className={`p-1 rounded ${
                                isOwn
                                  ? 'text-sky-100 hover:bg-sky-700'
                                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                              }`}
                            >
                              <Reply className="h-3 w-3" />
                            </button>
                            {(chat.membership.canPin ||
                              chat.type === 'direct' ||
                              chat.type === 'saved') && (
                              <button
                                type="button"
                                title="Pin message"
                                onClick={() => onPinMessage(msg.id)}
                                className={`p-1 rounded ${
                                  isOwn
                                    ? 'text-sky-100 hover:bg-sky-700'
                                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                }`}
                              >
                                <Pin className="h-3 w-3" />
                              </button>
                            )}
                            {isOwn && (
                              <button
                                type="button"
                                title="Edit"
                                onClick={() => {
                                  setReplyTo(null);
                                  setEditingMsg(msg);
                                  setComposerText(msg.content);
                                }}
                                className="p-1 rounded text-sky-100 hover:bg-sky-700"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                            {(isOwn || chat.membership.canDeleteOthers) && (
                              <button
                                type="button"
                                title="Delete for everyone"
                                onClick={() => onDeleteMessage(msg)}
                                className={`p-1 rounded ${
                                  isOwn
                                    ? 'text-sky-100 hover:bg-sky-700'
                                    : 'text-slate-400 hover:text-rose-600'
                                }`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span />
                        )}

                        <div
                          className={`flex items-center gap-1.5 text-[11px] font-mono tabular-nums shrink-0 ${
                            isOwn ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {chat.type === 'channel' && (
                            <span className="inline-flex items-center gap-0.5 mr-1">
                              <Eye className="h-3 w-3" />
                              <span>{msg.viewsCount}</span>
                            </span>
                          )}
                          {msg.isSilent && <BellOff className="h-3 w-3" />}
                          {chat.type === 'secret' && msg.expiresAt && (
                            <Lock className="h-3 w-3 text-emerald-300 dark:text-emerald-400" />
                          )}
                          {msg.isEdited && <span>edited</span>}
                          <span>{formatMessageTime(msg.createdAt)}</span>
                          {isOwn && (
                            <span>
                              {msg.pendingOffline ? (
                                <Clock className="h-3 w-3" />
                              ) : isReadByPeer ? (
                                <CheckCheck className="h-3.5 w-3.5" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </div>
      </div>

      {/* Composer */}
      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3 z-10 shrink-0">
        {(replyTo || editingMsg) && (
          <div className="mb-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                {editingMsg
                  ? `Editing message (v${editingMsg.editVersion})`
                  : `Replying to ${replyTo?.sender?.displayName || 'message'}`}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                {editingMsg ? editingMsg.content : replyTo?.content}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReplyTo(null);
                setEditingMsg(null);
                setComposerText('');
              }}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {uploadProgress !== null && (
          <div className="mb-2">
            <div className="flex justify-between text-[11px] font-mono text-slate-500 mb-1">
              <span>Uploading chunked media...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-600 transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {sendError && (
          <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">{sendError}</p>
        )}

        {!chat.membership.canPost ? (
          <div className="py-2 text-center text-xs text-slate-500 dark:text-slate-400">
            Broadcast channel · Only channel administrators can post messages.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleFileUpload(file);
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Chunked File Upload"
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsSilent((s) => !s)}
              title={isSilent ? 'Silent message enabled' : 'Send with notification'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
                isSilent
                  ? 'bg-sky-50 border-sky-200 text-sky-700 dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isSilent ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </button>

            {isRecording ? (
              <div className="flex-1 px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-center justify-between">
                <span className="text-xs font-mono font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                  Recording voice note · {recordingSeconds}s
                </span>
                <button
                  type="button"
                  onClick={stopVoiceRecording}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-rose-600 text-white text-xs font-semibold"
                >
                  <Square className="h-3 w-3" />
                  <span>Stop & Send</span>
                </button>
              </div>
            ) : (
              <textarea
                rows={1}
                value={composerText}
                onChange={(e) => handleInputChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit(e);
                  }
                }}
                placeholder={
                  chat.type === 'secret'
                    ? `Write an ephemeral message (${chat.selfDestructSeconds}s timer)...`
                    : chat.type === 'bot'
                      ? 'Send a /command or message to this bot...'
                      : 'Write a message...'
                }
                className="flex-1 resize-none px-3.5 py-2.5 text-sm rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 max-h-32"
              />
            )}

            {!isRecording && !composerText.trim() && !editingMsg ? (
              <button
                type="button"
                onClick={startVoiceRecording}
                title="Record voice note"
                className="p-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white transition-colors shrink-0"
              >
                <Mic className="h-4 w-4" />
              </button>
            ) : !isRecording ? (
              <button
                type="submit"
                disabled={!composerText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">{editingMsg ? 'Save' : 'Send'}</span>
              </button>
            ) : null}
          </form>
        )}
      </footer>
    </div>
  );
}
