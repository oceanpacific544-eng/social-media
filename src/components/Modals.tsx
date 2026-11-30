import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bot,
  Check,
  Compass,
  Copy,
  Laptop,
  Lock,
  LogOut,
  Megaphone,
  Search,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { apiRequest } from '../lib/api';
import type {
  BotAccount,
  DeviceSession,
  PeerUserSummary,
  PublicRoomItem,
  StoryItem,
  UserProfile,
} from '../types';

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[88vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

/* 1. Profile, QR Code & OTP Device Verification Modal */
export function ProfileModal({
  user,
  onSave,
  onSignOut,
  onClose,
}: {
  user: UserProfile;
  onSave: (patch: {
    displayName: string;
    username: string;
    bio: string;
    twoFaEnabled: boolean;
    twoFaHint: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
  onClose: () => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username || '');
  const [bio, setBio] = useState(user.bio || '');
  const [twoFaEnabled, setTwoFaEnabled] = useState(user.twoFaEnabled);
  const [twoFaHint, setTwoFaHint] = useState(user.twoFaHint || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpStatus, setOtpStatus] = useState<string | null>(null);

  const shareUrl = `${window.location.origin}/?u=${encodeURIComponent(username || user.uid)}`;

  const requestOtp = async () => {
    setOtpStatus(null);
    const res = await apiRequest<{ challenge: { id: string }; previewCode: string }>(
      '/api/auth/otp/request',
      {
        method: 'POST',
        body: JSON.stringify({ destination: user.email, purpose: 'device_verify' }),
      }
    );
    setOtpChallengeId(res.challenge.id);
    setOtpPreviewCode(res.previewCode);
  };

  const verifyOtp = async () => {
    if (!otpChallengeId) return;
    try {
      await apiRequest('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: otpChallengeId, code: otpInput }),
      });
      setOtpStatus('Device challenge verified cleanly.');
      setOtpChallengeId(null);
    } catch (err) {
      setOtpStatus(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  return (
    <ModalShell title="Profile & Public Handle" onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <div className="p-2.5 bg-white rounded-lg border border-slate-200 shrink-0">
            <QRCodeSVG value={shareUrl} size={96} />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {user.displayName}
            </p>
            <p className="text-xs font-mono text-sky-600 dark:text-sky-400">
              @{username || 'username'}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Share this QR code or @handle so teammates can open a direct or secret chat with you.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Public @username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="alex_morgan"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bio
            </label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  2FA Cloud Password Protection
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Require secondary verification for new device authorizations
                </p>
              </div>
              <input
                type="checkbox"
                checked={twoFaEnabled}
                onChange={(e) => setTwoFaEnabled(e.target.checked)}
                className="h-4 w-4 accent-sky-600"
              />
            </label>
            {twoFaEnabled && (
              <input
                type="text"
                value={twoFaHint}
                onChange={(e) => setTwoFaHint(e.target.value)}
                placeholder="Cloud password hint (optional)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            )}

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  OTP Device Challenge
                </span>
                <button
                  type="button"
                  onClick={requestOtp}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Send OTP Code
                </button>
              </div>
              {otpChallengeId && (
                <div className="space-y-2">
                  <p className="text-[11px] font-mono text-slate-500">
                    Code issued for {user.email}: <strong className="text-slate-900 dark:text-white">{otpPreviewCode}</strong>
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="6-digit OTP"
                      className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={verifyOtp}
                      className="px-3 py-1.5 rounded bg-sky-600 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                  </div>
                </div>
              )}
              {otpStatus && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{otpStatus}</p>
              )}
            </div>
          </div>
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                await onSave({ displayName, username, bio, twoFaEnabled, twoFaHint });
                onClose();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to save profile.');
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/* 2. Active Multi-Device JWT Sessions Modal */
export function ActiveSessionsModal({ onClose }: { onClose: () => void }) {
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ sessions: DeviceSession[] }>('/api/sessions');
      setSessions(data.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sessions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleRevoke = async (sessionId: string) => {
    await apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  const handleRevokeOthers = async () => {
    await apiRequest('/api/sessions/revoke-others', { method: 'POST' });
    setSessions((prev) => prev.filter((s) => s.isCurrent));
  };

  const currentSession = sessions.find((s) => s.isCurrent);
  const otherSessions = sessions.filter((s) => !s.isCurrent);

  return (
    <ModalShell title="Active JWT Device Sessions" onClose={onClose}>
      <div className="space-y-5">
        {loading ? (
          <p className="text-xs text-slate-500">Loading active device sessions...</p>
        ) : error ? (
          <p className="text-xs text-rose-600">{error}</p>
        ) : (
          <>
            {currentSession && (
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  This Device
                </p>
                <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Laptop className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {currentSession.deviceName}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                        {currentSession.ipAddress} · {currentSession.location} · Active now
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Other Active Sessions ({otherSessions.length})
                </p>
                {otherSessions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRevokeOthers}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Terminate all other sessions
                  </button>
                )}
              </div>

              {otherSessions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No other devices are currently signed in.
                </p>
              ) : (
                <div className="space-y-2">
                  {otherSessions.map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {s.platform === 'mobile' ? (
                          <Smartphone className="h-4 w-4 text-slate-500 shrink-0" />
                        ) : (
                          <Laptop className="h-4 w-4 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {s.deviceName}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                            {s.ipAddress} · {new Date(s.lastActiveAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevoke(s.id)}
                        title="Terminate session"
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}

/* 3. New Chat / Supergroup / Channel / Secret Chat Modal */
export function NewConversationModal({
  onCreated,
  onClose,
}: {
  onCreated: (chatId: number) => Promise<void>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'direct' | 'secret' | 'supergroup' | 'channel'>('direct');
  const [userQuery, setUserQuery] = useState('');
  const [users, setUsers] = useState<PeerUserSummary[]>([]);
  const [selfDestructSeconds, setSelfDestructSeconds] = useState(30);
  const [title, setTitle] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [isForumEnabled, setIsForumEnabled] = useState(true);
  const [slowModeSeconds, setSlowModeSeconds] = useState(0);
  const [signAdminMessages, setSignAdminMessages] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'direct' && tab !== 'secret') return;
    let active = true;
    apiRequest<{ users: PeerUserSummary[] }>(
      `/api/users/search?q=${encodeURIComponent(userQuery)}`
    )
      .then((res) => {
        if (active) setUsers(res.users);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, userQuery]);

  const startDirectOrSecret = async (targetUserId: number) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ chatId: number }>('/api/chats', {
        method: 'POST',
        body: JSON.stringify({
          type: tab,
          targetUserId,
          selfDestructSeconds,
        }),
      });
      await onCreated(res.chatId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setSubmitting(false);
    }
  };

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ chatId: number }>('/api/chats', {
        method: 'POST',
        body: JSON.stringify({
          type: tab,
          title,
          username: handle || undefined,
          description,
          isForumEnabled,
          slowModeSeconds,
          signAdminMessages,
        }),
      });
      await onCreated(res.chatId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="New Conversation" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'direct', label: 'Direct', icon: UserPlus },
              { id: 'secret', label: 'Secret', icon: Lock },
              { id: 'supergroup', label: 'Group', icon: Users },
              { id: 'channel', label: 'Channel', icon: Megaphone },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  tab === item.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'direct' || tab === 'secret' ? (
          <div className="space-y-3">
            {tab === 'secret' && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <span className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  Self-destruct timer
                </span>
                <select
                  value={selfDestructSeconds}
                  onChange={(e) => setSelfDestructSeconds(Number(e.target.value))}
                  className="text-xs px-2 py-1 rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700"
                >
                  <option value={15}>15 seconds</option>
                  <option value={30}>30 seconds</option>
                  <option value={60}>1 minute</option>
                  <option value={300}>5 minutes</option>
                </select>
              </div>
            )}

            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search users by @username or name..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {users.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No other registered users found yet. Sign in from another account or create a
                  public Supergroup / Channel.
                </p>
              ) : (
                users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => startDirectOrSecret(u.id)}
                    className="w-full py-2.5 px-2 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg transition-colors text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={u.displayName} src={u.avatarUrl} size="sm" isOnline={u.isOnline} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {u.displayName}
                        </p>
                        <p className="text-xs text-slate-500 truncate">@{u.username || 'user'}</p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                      Message
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={createRoom} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {tab === 'channel' ? 'Channel Name' : 'Supergroup Name'}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tab === 'channel' ? 'Engineering Updates' : 'Distributed Systems Guild'}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Public @handle (optional)
              </label>
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="systems_guild"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            {tab === 'supergroup' ? (
              <div className="space-y-2.5 pt-1">
                <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                  <span>Enable Forum Topics (threaded sub-channels)</span>
                  <input
                    type="checkbox"
                    checked={isForumEnabled}
                    onChange={(e) => setIsForumEnabled(e.target.checked)}
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
                <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                  <span>Slow mode cooldown</span>
                  <select
                    value={slowModeSeconds}
                    onChange={(e) => setSlowModeSeconds(Number(e.target.value))}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value={0}>Off</option>
                    <option value={10}>10 seconds</option>
                    <option value={30}>30 seconds</option>
                    <option value={60}>1 minute</option>
                  </select>
                </div>
              </div>
            ) : (
              <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 pt-1">
                <span>Sign admin posts with author name</span>
                <input
                  type="checkbox"
                  checked={signAdminMessages}
                  onChange={(e) => setSignAdminMessages(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
              </label>
            )}

            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting || !title.trim()}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {submitting
                  ? 'Creating...'
                  : tab === 'channel'
                    ? 'Create Channel'
                    : 'Create Supergroup'}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalShell>
  );
}

/* 4. Discover Public Channels & Supergroups Modal */
export function DiscoverModal({
  onJoined,
  onClose,
}: {
  onJoined: (chatId: number) => Promise<void>;
  onClose: () => void;
}) {
  const [rooms, setRooms] = useState<PublicRoomItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ rooms: PublicRoomItem[] }>('/api/chats/discover')
      .then((res) => setRooms(res.rooms))
      .finally(() => setLoading(false));
  }, []);

  return (
    <ModalShell title="Discover Channels & Supergroups" onClose={onClose}>
      {loading ? (
        <p className="text-xs text-slate-500">Searching public rooms...</p>
      ) : rooms.length === 0 ? (
        <div className="py-8 text-center">
          <Compass className="h-8 w-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No public channels or supergroups yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Create a Supergroup or Broadcast Channel from New Conversation to publish one here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {rooms.map((room) => (
            <div key={room.id} className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={room.title} type={room.type} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {room.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {room.type === 'channel' ? 'Channel' : 'Supergroup'}
                    {room.username ? ` · @${room.username}` : ''}
                  </p>
                </div>
              </div>
              {room.isJoined ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onJoined(room.id);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Open
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/chats/${room.id}/join`, { method: 'POST' });
                    await onJoined(room.id);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                >
                  Join
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}

/* 5. Ephemeral Stories Viewer & Creator Modal */
export function StoryModal({
  mode,
  story,
  onCreated,
  onClose,
}: {
  mode: 'view' | 'create';
  story: StoryItem | null;
  onCreated: () => Promise<void>;
  onClose: () => void;
}) {
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<'everyone' | 'contacts' | 'close_friends'>('everyone');
  const [bgGradient, setBgGradient] = useState('from-sky-600 to-indigo-700');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode === 'view' && story) {
      apiRequest(`/api/stories/${story.story.id}/view`, { method: 'POST' }).catch(() => {});
    }
  }, [mode, story]);

  if (mode === 'view' && story) {
    return (
      <ModalShell title={`Story by ${story.author.displayName}`} onClose={onClose}>
        <div
          className={`rounded-xl p-8 min-h-64 bg-gradient-to-br ${story.story.bgGradient} text-white flex flex-col justify-between`}
        >
          <div className="flex items-center justify-between text-xs opacity-90">
            <span>@{story.author.username || 'user'}</span>
            <span>
              {story.story.privacy.replace('_', ' ')} · {story.story.viewsCount + 1} views
            </span>
          </div>
          <p className="text-lg font-semibold leading-snug my-8">{story.story.caption}</p>
          <p className="text-[11px] opacity-80 font-mono">
            Expires {new Date(story.story.expiresAt).toLocaleString()}
          </p>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title="Publish 24h Story" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!caption.trim()) return;
          setSaving(true);
          try {
            await apiRequest('/api/stories', {
              method: 'POST',
              body: JSON.stringify({ caption, privacy, bgGradient }),
            });
            await onCreated();
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-4"
      >
        <div
          className={`rounded-xl p-6 min-h-40 bg-gradient-to-br ${bgGradient} text-white flex items-center justify-center`}
        >
          <textarea
            rows={3}
            required
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Share a 24-hour update..."
            className="w-full bg-transparent text-center text-base font-semibold placeholder:text-white/70 focus:outline-none resize-none"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {[
              'from-sky-600 to-indigo-700',
              'from-emerald-600 to-teal-700',
              'from-slate-700 to-slate-900',
              'from-amber-600 to-rose-700',
            ].map((grad) => (
              <button
                key={grad}
                type="button"
                onClick={() => setBgGradient(grad)}
                className={`h-7 w-7 rounded-full bg-gradient-to-br ${grad} ${
                  bgGradient === grad ? 'ring-2 ring-sky-500 ring-offset-2' : ''
                }`}
              />
            ))}
          </div>

          <select
            value={privacy}
            onChange={(e) =>
              setPrivacy(e.target.value as 'everyone' | 'contacts' | 'close_friends')
            }
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="everyone">Everyone</option>
            <option value="contacts">Contacts</option>
            <option value="close_friends">Close Friends</option>
          </select>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || !caption.trim()}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {saving ? 'Publishing...' : 'Publish Story'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/* 6. Bot API & Webhook Studio Modal */
export function BotStudioModal({
  onOpenBotChat,
  onClose,
}: {
  onOpenBotChat: (chatId: number) => Promise<void>;
  onClose: () => void;
}) {
  const [botsList, setBotsList] = useState<BotAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBots = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ bots: BotAccount[] }>('/api/bots');
      setBotsList(res.bots);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBots();
  }, []);

  const handleCreateBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setCreatedToken(null);
    try {
      const res = await apiRequest<{ bot: BotAccount; apiToken: string }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({
          username,
          displayName,
          description,
          webhookUrl,
        }),
      });
      setCreatedToken(res.apiToken);
      setUsername('');
      setDisplayName('');
      setDescription('');
      setWebhookUrl('');
      await loadBots();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register bot.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <ModalShell title="Bot API & Webhook Framework" onClose={onClose}>
      <div className="space-y-5">
        {createdToken && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-2">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              Bot registered. Copy your HTTP Bot API token now (shown once):
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded border border-emerald-200 dark:border-emerald-800 truncate">
                {createdToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(createdToken);
                  setCopiedToken(true);
                  setTimeout(() => setCopiedToken(false), 1800);
                }}
                className="p-1.5 rounded bg-emerald-600 text-white"
              >
                {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={handleCreateBot}
          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            Create New @bot Account
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display Name (e.g. Deploy Bot)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@handle ending in _bot"
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Bot description (optional)"
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <input
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="Webhook URL (optional, https://...)"
            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {creating ? 'Registering...' : 'Register Bot'}
            </button>
          </div>
        </form>

        <div>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Available Bots ({botsList.length})
          </p>
          {loading ? (
            <p className="text-xs text-slate-500">Loading bots...</p>
          ) : botsList.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No bots registered yet. Create your first @bot above to test /commands and inline
              buttons.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {botsList.map((b) => (
                <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {b.displayName}
                      </p>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        @{b.username} · {b.webhookUrl ? 'Webhook' : 'Built-in router'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiRequest<{ chatId: number }>(
                          `/api/bots/${b.id}/chat`,
                          { method: 'POST' }
                        );
                        await onOpenBotChat(res.chatId);
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      Open Chat
                    </button>
                    {b.isMine && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/bots/${b.id}`, { method: 'DELETE' });
                          await loadBots();
                        }}
                        title="Delete bot"
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
