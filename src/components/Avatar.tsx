import { Bookmark, Bot, Hash, Lock, Megaphone, Users } from 'lucide-react';
import { useState } from 'react';

interface AvatarProps {
  name: string;
  src?: string | null;
  type?: 'saved' | 'direct' | 'secret' | 'supergroup' | 'channel' | 'bot' | 'user';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isOnline?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-xs',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
};

const PALETTE = [
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-slate-700 text-white',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getTone(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum += name.charCodeAt(i);
  }
  return PALETTE[sum % PALETTE.length];
}

export function Avatar({
  name,
  src,
  type = 'user',
  size = 'md',
  isOnline = false,
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const sizeClass = SIZE_CLASSES[size];

  if (type === 'saved') {
    return (
      <div
        className={`${sizeClass} relative shrink-0 rounded-full bg-sky-600 text-white flex items-center justify-center font-semibold`}
      >
        <Bookmark className="h-4 w-4" />
      </div>
    );
  }

  return (
    <div className={`relative shrink-0 ${sizeClass}`}>
      {src && !imgFailed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full rounded-full object-cover border border-slate-200 dark:border-slate-700"
        />
      ) : (
        <div
          className={`h-full w-full rounded-full flex items-center justify-center font-semibold tracking-tight ${
            type === 'channel'
              ? 'bg-slate-800 text-white dark:bg-slate-700'
              : type === 'supergroup'
                ? 'bg-sky-700 text-white'
                : type === 'secret'
                  ? 'bg-emerald-700 text-white'
                  : type === 'bot'
                    ? 'bg-indigo-600 text-white'
                    : getTone(name)
          }`}
        >
          {type === 'channel' ? (
            <Megaphone className="h-4 w-4" />
          ) : type === 'supergroup' ? (
            <Users className="h-4 w-4" />
          ) : type === 'secret' ? (
            <Lock className="h-4 w-4" />
          ) : type === 'bot' ? (
            <Bot className="h-4 w-4" />
          ) : (
            getInitials(name)
          )}
        </div>
      )}

      {isOnline && (
        <span
          title="Online now"
          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
}

export function ChatTypeIcon({ type }: { type: string }) {
  if (type === 'channel') return <Megaphone className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
  if (type === 'supergroup') return <Hash className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
  if (type === 'secret') return <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  if (type === 'saved') return <Bookmark className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />;
  if (type === 'bot') return <Bot className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
  return null;
}
