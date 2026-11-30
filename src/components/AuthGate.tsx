import { useState } from 'react';
import { ShieldCheck, MessageSquare, Laptop, Moon, Sun, ArrowRight } from 'lucide-react';

interface AuthGateProps {
  onGoogleSignIn: (deviceName: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function detectDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Web Desktop';
  const ua = navigator.userAgent;
  const browser = ua.includes('Edg')
    ? 'Edge'
    : ua.includes('Chrome')
      ? 'Chrome'
      : ua.includes('Firefox')
        ? 'Firefox'
        : ua.includes('Safari')
          ? 'Safari'
          : 'Browser';
  const os = ua.includes('Mac')
    ? 'macOS'
    : ua.includes('Windows')
      ? 'Windows'
      : ua.includes('Linux')
        ? 'Linux'
        : ua.includes('Android')
          ? 'Android'
          : ua.includes('iPhone') || ua.includes('iPad')
            ? 'iOS'
            : 'Desktop';
  return `${browser} on ${os}`;
}

export function AuthGate({
  onGoogleSignIn,
  isLoading,
  error,
  theme,
  onToggleTheme,
}: AuthGateProps) {
  const [deviceName, setDeviceName] = useState(detectDefaultDeviceName);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 md:px-12 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 font-display">
          TeleCloud
        </div>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <span className="whitespace-nowrap shrink-0">Cloud Sync</span>
          <span className="whitespace-nowrap shrink-0">Supergroups</span>
          <span className="whitespace-nowrap shrink-0">Channels</span>
          <span className="whitespace-nowrap shrink-0">Active Sessions</span>
        </nav>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <section className="lg:col-span-7 flex flex-col justify-between p-8 md:p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-sky-600 dark:text-sky-400 tracking-wide">
                Cloud Messaging Platform
              </p>
              <h1 className="mt-3 text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                Real-time conversations synchronized across every device
              </h1>
              <p className="mt-4 text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Connect instantaneously across desktop and mobile sessions with ordered cloud
                message streams, forum-enabled supergroups, broadcast channels, and offline-ready
                sync.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-slate-200 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <MessageSquare className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Cloud & Secret Chats</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Monotonic sequence ordering with offline outbox replay and read receipts.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Laptop className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>JWT Device Sessions</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Inspect active logins, IP metadata, and remotely terminate devices anytime.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Row-Level Access</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Every message, channel post, and topic is verified against PostgreSQL membership.
                </p>
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 p-8 md:p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-center">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Sign in to TeleCloud
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Authenticate with Google to initialize your cloud workspace and register this device
              session.
            </p>

            <div className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="device-name-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Device label for Active Sessions
                </label>
                <input
                  id="device-name-input"
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  maxLength={64}
                  placeholder="e.g. Chrome on macOS"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={isLoading}
                onClick={() => onGoogleSignIn(deviceName.trim() || 'Web Browser')}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <span>{isLoading ? 'Connecting session...' : 'Continue with Google'}</span>
                {!isLoading && <ArrowRight className="h-4 w-4" />}
              </button>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>JWT + Firebase Identity</span>
              <span>·</span>
              <span>Cloud SQL PostgreSQL</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
