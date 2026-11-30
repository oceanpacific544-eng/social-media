export interface StreamEventEnvelope<T = unknown> {
  streamId: string;
  streamKey: string;
  event: string;
  chatId: number | null;
  seq: number | null;
  payload: T;
  publishedAt: number;
}

export interface PresenceRecord {
  userId: number;
  sessionId: string;
  status: 'online' | 'away';
  typingInChatId: number | null;
  expiresAt: number;
}

export const REDIS_KEYSPACE = {
  chatStream: (chatId: number) => `stream:chat:${chatId}:events`,
  userInboxChannel: (userId: number) => `pubsub:user:${userId}:inbox`,
  presenceKey: (userId: number) => `presence:user:${userId}`,
  typingKey: (chatId: number, userId: number) => `typing:chat:${chatId}:user:${userId}`,
  unreadCounterHash: (userId: number) => `unread:user:${userId}`,
} as const;

type StreamListener = (envelope: StreamEventEnvelope) => void;

/**
 * Redis-compatible Streams & Pub/Sub event bus.
 * Uses ring-buffered per-chat streams (`XADD` / `XREAD` semantics) and
 * fan-out user channels (`PUBLISH` / `SUBSCRIBE`) in single-node mode,
 * ready to swap for an external Redis Cluster adapter in multi-pod deployments.
 */
class InMemoryRealtimeBus {
  private readonly maxStreamLength = 500;
  private readonly streams = new Map<string, StreamEventEnvelope[]>();
  private readonly userSubscribers = new Map<number, Set<StreamListener>>();
  private readonly presence = new Map<number, PresenceRecord>();
  private sequenceCounter = 0;

  publishToChatStream<T>(
    chatId: number,
    memberUserIds: number[],
    event: string,
    payload: T,
    seq: number | null = null
  ): StreamEventEnvelope<T> {
    const streamKey = REDIS_KEYSPACE.chatStream(chatId);
    const now = Date.now();
    this.sequenceCounter = (this.sequenceCounter + 1) % 10000;
    const streamId = `${now}-${this.sequenceCounter}`;

    const envelope: StreamEventEnvelope<T> = {
      streamId,
      streamKey,
      event,
      chatId,
      seq,
      payload,
      publishedAt: now,
    };

    const existing = this.streams.get(streamKey) ?? [];
    existing.push(envelope);
    if (existing.length > this.maxStreamLength) {
      existing.splice(0, existing.length - this.maxStreamLength);
    }
    this.streams.set(streamKey, existing);

    for (const userId of memberUserIds) {
      const listeners = this.userSubscribers.get(userId);
      if (!listeners) continue;
      for (const listener of listeners) {
        listener(envelope);
      }
    }

    return envelope;
  }

  readChatStreamSince(chatId: number, afterStreamId?: string, afterSeq?: number): StreamEventEnvelope[] {
    const streamKey = REDIS_KEYSPACE.chatStream(chatId);
    const entries = this.streams.get(streamKey) ?? [];
    if (!afterStreamId && typeof afterSeq !== 'number') {
      return [...entries];
    }

    return entries.filter((entry) => {
      if (typeof afterSeq === 'number' && entry.seq !== null) {
        return entry.seq > afterSeq;
      }
      if (afterStreamId) {
        return entry.streamId > afterStreamId;
      }
      return true;
    });
  }

  subscribeUser(userId: number, listener: StreamListener): () => void {
    const set = this.userSubscribers.get(userId) ?? new Set<StreamListener>();
    set.add(listener);
    this.userSubscribers.set(userId, set);
    return () => {
      const current = this.userSubscribers.get(userId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.userSubscribers.delete(userId);
      }
    };
  }

  heartbeatPresence(userId: number, sessionId: string, typingInChatId: number | null = null) {
    this.presence.set(userId, {
      userId,
      sessionId,
      status: 'online',
      typingInChatId,
      expiresAt: Date.now() + 45_000,
    });
  }

  clearPresence(userId: number, sessionId: string) {
    const current = this.presence.get(userId);
    if (current && current.sessionId === sessionId) {
      this.presence.delete(userId);
    }
  }

  isUserOnline(userId: number): boolean {
    const current = this.presence.get(userId);
    if (!current) return false;
    if (current.expiresAt < Date.now()) {
      this.presence.delete(userId);
      return false;
    }
    return true;
  }
}

export const realtimeBus = new InMemoryRealtimeBus();
