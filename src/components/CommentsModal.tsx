import { useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { Avatar } from './Avatar';
import type { ChatMessage } from '../types';

interface CommentsModalProps {
  chatId: number;
  rootMessage: ChatMessage;
  comments: ChatMessage[];
  onSetComments: (items: ChatMessage[]) => void;
  onCommentAdded: (rootMessageId: number) => void;
  onClose: () => void;
}

export function CommentsModal({
  chatId,
  rootMessage,
  comments,
  onSetComments,
  onCommentAdded,
  onClose,
}: CommentsModalProps) {
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ messages: ChatMessage[] }>(
      `/api/chats/${chatId}/messages/${rootMessage.id}/comments`
    )
      .then((res) => {
        if (active) onSetComments(res.messages);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chatId, rootMessage.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const res = await apiRequest<{ comment: ChatMessage }>(
        `/api/chats/${chatId}/messages/${rootMessage.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ content: text.trim() }),
        }
      );
      setText('');
      onSetComments(
        comments.some((c) => c.id === res.comment.id)
          ? comments
          : [...comments, res.comment]
      );
      onCommentAdded(rootMessage.id);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Channel Post Discussion
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {comments.length} comment{comments.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close discussion"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
          <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
            {rootMessage.authorSignature || 'Channel Post'}
          </p>
          <p className="mt-1 text-sm text-slate-800 dark:text-slate-200 line-clamp-3">
            {rootMessage.content}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <p className="text-xs text-slate-500">Loading comments...</p>
          ) : comments.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              No comments yet. Start the discussion thread below.
            </p>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="flex items-start gap-2.5">
                <Avatar
                  name={c.sender?.displayName || 'Member'}
                  src={c.sender?.avatarUrl}
                  size="xs"
                />
                <div className="flex-1 min-w-0 p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {c.sender?.displayName || 'Member'}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {new Date(c.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                    {c.content}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a comment..."
            className="flex-1 px-3 py-2 text-sm rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Reply</span>
          </button>
        </form>
      </div>
    </div>
  );
}
