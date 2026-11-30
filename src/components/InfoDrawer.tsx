import { useState } from 'react';
import { Check, Copy, Image, Lock, Settings, Shield, Users, X } from 'lucide-react';
import { Avatar } from './Avatar';
import type { ChatMemberItem, ChatSummary } from '../types';

interface InfoDrawerProps {
  chat: ChatSummary | null;
  members: ChatMemberItem[];
  wallpaper: 'alpine' | 'botanical' | 'neutral';
  onChangeWallpaper: (wp: 'alpine' | 'botanical' | 'neutral') => void;
  onUpdateChatSettings: (patch: {
    slowModeSeconds?: number;
    isForumEnabled?: boolean;
    signAdminMessages?: boolean;
  }) => Promise<void>;
  onUpdateMemberRole: (
    targetUserId: number,
    patch: { role?: 'admin' | 'member' | 'subscriber'; canPost?: boolean; canPin?: boolean }
  ) => Promise<void>;
  onClose: () => void;
}

export function InfoDrawer({
  chat,
  members,
  wallpaper,
  onChangeWallpaper,
  onUpdateChatSettings,
  onUpdateMemberRole,
  onClose,
}: InfoDrawerProps) {
  const [copied, setCopied] = useState(false);

  if (!chat) return null;

  const handleSlug = chat.peerUser?.username || chat.username;
  const isAdmin = chat.membership.role === 'owner' || chat.membership.role === 'admin';

  return (
    <aside className="w-80 shrink-0 h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-y-auto">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Conversation Info</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close info drawer"
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Identity Block */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col items-center text-center">
        <Avatar
          name={chat.title}
          src={chat.avatarUrl}
          type={chat.type}
          size="lg"
          isOnline={Boolean(chat.peerUser?.isOnline)}
        />
        <h4 className="mt-3 text-base font-bold text-slate-900 dark:text-white">{chat.title}</h4>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {chat.type === 'saved'
            ? 'Cloud Storage'
            : chat.type === 'secret'
              ? `Secret E2EE · ${chat.selfDestructSeconds}s self-destruct`
              : chat.type === 'channel'
                ? `Broadcast Channel · ${chat.memberCount} subscribers`
                : chat.type === 'supergroup'
                  ? `Supergroup · ${chat.memberCount} members`
                  : chat.type === 'bot'
                    ? 'Bot Integration'
                    : chat.peerUser?.isOnline
                      ? 'Online now'
                      : 'Direct Cloud Chat'}
        </p>

        {handleSlug && (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(`@${handleSlug}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <span>@{handleSlug}</span>
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        {chat.description && (
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {chat.description}
          </p>
        )}
      </div>

      {/* Supergroup & Channel Admin Controls */}
      {isAdmin && (chat.type === 'supergroup' || chat.type === 'channel') && (
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Settings className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Admin Controls</span>
          </div>

          {chat.type === 'supergroup' && (
            <>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>Slow Mode</span>
                <select
                  value={chat.slowModeSeconds}
                  onChange={(e) =>
                    void onUpdateChatSettings({ slowModeSeconds: Number(e.target.value) })
                  }
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value={0}>Off</option>
                  <option value={10}>10s</option>
                  <option value={30}>30s</option>
                  <option value={60}>1m</option>
                  <option value={300}>5m</option>
                </select>
              </div>
              <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <span>Forum Topics Enabled</span>
                <input
                  type="checkbox"
                  checked={chat.isForumEnabled}
                  onChange={(e) =>
                    void onUpdateChatSettings({ isForumEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-sky-600"
                />
              </label>
            </>
          )}

          {chat.type === 'channel' && (
            <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <span>Sign Admin Posts</span>
              <input
                type="checkbox"
                checked={chat.signAdminMessages}
                onChange={(e) =>
                  void onUpdateChatSettings({ signAdminMessages: e.target.checked })
                }
                className="h-4 w-4 accent-sky-600"
              />
            </label>
          )}
        </div>
      )}

      {/* Chat Wallpaper Selector */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
          <Image className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>Chat Wallpaper</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'alpine', label: 'Alpine' },
              { id: 'botanical', label: 'Botanical' },
              { id: 'neutral', label: 'Minimal' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeWallpaper(item.id)}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                wallpaper === item.id
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Security & Sequence Metadata */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          {chat.type === 'secret' ? (
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Shield className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          )}
          <span>Sync & Protection</span>
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
          <div className="flex justify-between">
            <span>Latest Sequence</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
              #{chat.lastMessageSeq}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Your Read Pointer</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
              #{chat.membership.lastReadSeq}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Role</span>
            <span className="capitalize text-slate-900 dark:text-slate-200">
              {chat.membership.role}
            </span>
          </div>
        </div>
      </div>

      {/* Member Roster */}
      <div className="p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Users className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Members</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">{members.length}</span>
        </div>
        <div className="space-y-3">
          {members.map((m) => (
            <div key={m.userId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={m.displayName} src={m.avatarUrl} size="xs" isOnline={m.isOnline} />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {m.displayName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      @{m.username || 'user'}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize shrink-0">
                  {m.role}
                </span>
              </div>

              {isAdmin &&
                m.role !== 'owner' &&
                (chat.type === 'supergroup' || chat.type === 'channel') && (
                  <div className="pl-9 flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateMemberRole(m.userId, {
                          role: m.role === 'admin' ? 'member' : 'admin',
                          canPost: true,
                          canPin: m.role !== 'admin',
                        })
                      }
                      className="text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {m.role === 'admin' ? 'Demote' : 'Make Admin'}
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateMemberRole(m.userId, {
                          canPost: !m.canPost,
                        })
                      }
                      className="text-slate-500 dark:text-slate-400 hover:underline"
                    >
                      {m.canPost ? 'Mute Posts' : 'Allow Posts'}
                    </button>
                  </div>
                )}
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
