import {
  Bot,
  Check,
  CheckCheck,
  Compass,
  Laptop,
  Moon,
  Pin,
  Plus,
  Search,
  Sun,
  VolumeX,
} from 'lucide-react';
import { Avatar, ChatTypeIcon } from './Avatar';
import type { ChatFolder, ChatSummary, StoryItem, UserProfile } from '../types';

interface ChatListPaneProps {
  user: UserProfile;
  chats: ChatSummary[];
  folders: ChatFolder[];
  stories: StoryItem[];
  activeFolder: string;
  onSelectFolder: (filterType: string) => void;
  selectedChatId: number | null;
  onSelectChat: (chatId: number) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenProfile: () => void;
  onOpenSessions: () => void;
  onOpenNewChat: () => void;
  onOpenDiscover: () => void;
  onOpenBots: () => void;
  onOpenStory: (story: StoryItem) => void;
  onOpenCreateStory: () => void;
  typingByChat: Record<number, string>;
  loadingChats: boolean;
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ChatListPane({
  user,
  chats,
  folders,
  stories,
  activeFolder,
  onSelectFolder,
  selectedChatId,
  onSelectChat,
  searchQuery,
  onSearchChange,
  theme,
  onToggleTheme,
  onOpenProfile,
  onOpenSessions,
  onOpenNewChat,
  onOpenDiscover,
  onOpenBots,
  onOpenStory,
  onOpenCreateStory,
  typingByChat,
  loadingChats,
}: ChatListPaneProps) {
  const filteredChats = chats.filter((chat) => {
    const matchesSearch =
      !searchQuery.trim() ||
      chat.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (chat.username && chat.username.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (chat.lastMessage?.content.toLowerCase().includes(searchQuery.toLowerCase()) ?? false);

    if (!matchesSearch) return false;

    if (activeFolder === 'all') return true;
    if (activeFolder === 'unread') return chat.unreadCount > 0;
    if (activeFolder === 'direct') return chat.type === 'direct' || chat.type === 'secret';
    return chat.type === activeFolder;
  });

  const unreadTotal = chats.reduce((sum, c) => sum + c.unreadCount, 0);

  return (
    <div className="flex h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Left Navigation Rail */}
      <aside className="w-16 shrink-0 flex flex-col items-center justify-between py-4 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-4">
          <button
            type="button"
            onClick={onOpenProfile}
            title="Profile & QR Share"
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <Avatar name={user.displayName} src={user.avatarUrl} size="sm" isOnline />
          </button>

          <nav className="flex flex-col items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onSelectFolder('all')}
              title="All Conversations"
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-semibold transition-colors ${
                activeFolder === 'all'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={onOpenDiscover}
              title="Discover Channels & Supergroups"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Compass className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onOpenSessions}
              title="Active Device Sessions"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Laptop className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onOpenBots}
              title="Bot API & Webhooks"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Bot className="h-5 w-5" />
            </button>
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </aside>

      {/* Main Chat List Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Header */}
        <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
              TeleCloud
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              @{user.username || 'user'}
              {unreadTotal > 0 ? ` · ${unreadTotal} unread` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {/* Stories Strip */}
        <div className="px-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 overflow-x-auto py-1">
            <button
              type="button"
              onClick={onOpenCreateStory}
              className="flex flex-col items-center gap-1 shrink-0 group"
            >
              <div className="h-11 w-11 rounded-full border-2 border-dashed border-sky-500 dark:border-sky-400 flex items-center justify-center text-sky-600 dark:text-sky-400 group-hover:bg-sky-50 dark:group-hover:bg-sky-950/50 transition-colors">
                <Plus className="h-4 w-4" />
              </div>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 max-w-12 truncate">
                Story
              </span>
            </button>

            {stories.map((item) => (
              <button
                key={item.story.id}
                type="button"
                onClick={() => onOpenStory(item)}
                className="flex flex-col items-center gap-1 shrink-0"
              >
                <div className="p-0.5 rounded-full bg-gradient-to-tr from-sky-500 to-teal-400">
                  <div className="p-0.5 rounded-full bg-white dark:bg-slate-900">
                    <Avatar name={item.author.displayName} src={item.author.avatarUrl} size="sm" />
                  </div>
                </div>
                <span className="text-[11px] text-slate-700 dark:text-slate-300 max-w-12 truncate">
                  {item.author.displayName.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Search Input */}
        <div className="px-4 py-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search chats or @handles"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* Folder Filter Tabs */}
        <div className="px-4 pb-2 flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
          {folders.map((folder) => {
            const isActive = activeFolder === folder.filterType;
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => onSelectFolder(folder.filterType)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {folder.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onSelectFolder('unread')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              activeFolder === 'unread'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Unread
          </button>
        </div>

        {/* Chat Rows */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {loadingChats && chats.length === 0 ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="flex items-center gap-3 animate-pulse">
                  <div className="h-11 w-11 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-48 rounded bg-slate-100 dark:bg-slate-800/60" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No conversations match this filter
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Start a direct chat, create a supergroup, or discover public channels.
              </p>
              <button
                type="button"
                onClick={onOpenNewChat}
                className="mt-4 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors"
              >
                Start Conversation
              </button>
            </div>
          ) : (
            filteredChats.map((chat) => {
              const isSelected = chat.id === selectedChatId;
              const typingLabel = typingByChat[chat.id];
              const isOwnLast = chat.lastMessage?.senderId === user.id;
              const isReadByPeer =
                chat.lastMessage && chat.lastMessage.seq <= chat.maxPeerReadSeq;

              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${
                    isSelected
                      ? 'bg-sky-50 dark:bg-sky-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <Avatar
                    name={chat.title}
                    src={chat.avatarUrl}
                    type={chat.type}
                    size="md"
                    isOnline={Boolean(chat.peerUser?.isOnline)}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ChatTypeIcon type={chat.type} />
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {chat.title}
                        </span>
                        {chat.membership.isMuted && (
                          <VolumeX className="h-3 w-3 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isOwnLast && (
                          <span className="text-sky-600 dark:text-sky-400">
                            {isReadByPeer ? (
                              <CheckCheck className="h-3.5 w-3.5" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                          </span>
                        )}
                        {chat.lastMessage && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {formatShortTime(chat.lastMessage.createdAt)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p
                        className={`text-xs truncate ${
                          typingLabel
                            ? 'text-sky-600 dark:text-sky-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {typingLabel
                          ? `${typingLabel} is typing...`
                          : chat.lastMessage
                            ? chat.lastMessage.content
                            : chat.description || 'No messages yet'}
                      </p>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {chat.membership.isPinned && (
                          <Pin className="h-3 w-3 text-slate-400" />
                        )}
                        {chat.unreadCount > 0 && (
                          <span className="min-w-5 h-5 px-1.5 rounded-full bg-sky-600 text-white text-[11px] font-mono font-semibold tabular-nums flex items-center justify-center">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
