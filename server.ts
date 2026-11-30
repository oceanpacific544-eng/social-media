import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  assembleMediaBuffer,
  authenticateBotToken,
  completeMediaUpload,
  createBotAccount,
  createChatMessage,
  createDirectOrSecretChat,
  createForumTopic,
  createGroupOrChannel,
  createOtpChallenge,
  createStory,
  createUserFolder,
  deleteBotAccount,
  deleteChatMessage,
  deleteUserFolder,
  discoverPublicRooms,
  dispatchBotInteraction,
  editChatMessage,
  getChatMemberUserIds,
  getChatMembersList,
  getUserSessions,
  incrementChannelMessageViews,
  incrementStoryViews,
  initChunkedMediaUpload,
  joinPublicRoom,
  listActiveStories,
  listBotsDirectory,
  listChatMessages,
  listForumTopics,
  listUserChats,
  listUserFolders,
  markChatAsRead,
  openBotConversation,
  pinChatMessage,
  requireChatMembership,
  revokeOtherUserSessions,
  revokeUserSession,
  searchDirectoryUsers,
  storeMediaChunk,
  toggleMessageReaction,
  updateChatMemberPermissions,
  updateChatSettings,
  updateUserProfile,
  verifyOtpChallenge,
} from './src/db/repositories.ts';
import { verifyMediaAccessSignature } from './src/lib/mediaTokens.ts';
import {
  createDeviceSessionFromFirebaseToken,
  extractClientIp,
  requireSession,
  validateSessionToken,
  type AuthRequest,
} from './src/middleware/auth.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

interface SocketMeta {
  ws: WebSocket;
  userId: number;
  sessionId: string;
}

const socketsByUser = new Map<number, Set<SocketMeta>>();
const socketsBySession = new Map<string, SocketMeta>();

function sendWs(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToUser(userId: number, event: string, data: unknown) {
  const userSockets = socketsByUser.get(userId);
  if (!userSockets) return;
  for (const meta of userSockets) {
    sendWs(meta.ws, { event, data, ts: Date.now() });
  }
}

function broadcastToAllOnline(event: string, data: unknown) {
  for (const [, userSockets] of socketsByUser) {
    for (const meta of userSockets) {
      sendWs(meta.ws, { event, data, ts: Date.now() });
    }
  }
}

async function broadcastToChat(chatId: number, event: string, data: unknown) {
  const memberIds = await getChatMemberUserIds(chatId);
  for (const uid of memberIds) {
    broadcastToUser(uid, event, data);
  }
}

function disconnectSessionSocket(sessionId: string) {
  const meta = socketsBySession.get(sessionId);
  if (!meta) return;
  sendWs(meta.ws, { event: 'session:revoked', data: { sessionId }, ts: Date.now() });
  meta.ws.close(4001, 'Session revoked');
}

function handleRouteError(res: Response, err: unknown) {
  if (
    err instanceof BadRequestError ||
    err instanceof ForbiddenError ||
    err instanceof NotFoundError
  ) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  if (err instanceof ConflictError) {
    return res.status(409).json({ error: err.message, latestData: err.latestData });
  }
  console.error('API route error:', err);
  return res.status(500).json({ error: 'Internal server error. Please try again.' });
}

function parsePositiveInt(val: string | undefined): number | null {
  if (!val) return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

const CALL_SIGNAL_EVENTS = new Set([
  'call:offer',
  'call:answer',
  'call:ice-candidate',
  'call:hangup',
  'call:reject',
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (ws, req) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const token = reqUrl.searchParams.get('token') || '';
      if (!token) {
        ws.close(4001, 'Missing token');
        return;
      }

      const authCtx = await validateSessionToken(token);
      if (!authCtx) {
        ws.close(4001, 'Invalid session');
        return;
      }

      const meta: SocketMeta = {
        ws,
        userId: authCtx.user.id,
        sessionId: authCtx.sessionId,
      };

      const existingSet = socketsByUser.get(meta.userId) || new Set<SocketMeta>();
      const wasOffline = existingSet.size === 0;
      existingSet.add(meta);
      socketsByUser.set(meta.userId, existingSet);
      socketsBySession.set(meta.sessionId, meta);

      if (wasOffline) {
        await db
          .update(users)
          .set({ isOnline: true, lastSeenAt: new Date() })
          .where(eq(users.id, meta.userId));
      }

      sendWs(ws, {
        event: 'ws:ready',
        data: { userId: meta.userId, sessionId: meta.sessionId },
        ts: Date.now(),
      });

      ws.on('message', async (raw) => {
        try {
          const parsed = JSON.parse(raw.toString());
          if (!parsed || typeof parsed.event !== 'string') return;

          if (parsed.event === 'ping') {
            sendWs(ws, { event: 'pong', data: {}, ts: Date.now() });
            return;
          }

          if (parsed.event === 'typing:update') {
            const chatId = Number(parsed.data?.chatId);
            const isTyping = Boolean(parsed.data?.isTyping);
            if (!Number.isInteger(chatId) || chatId <= 0) return;

            try {
              await requireChatMembership(chatId, meta.userId);
              const memberIds = await getChatMemberUserIds(chatId);
              for (const memberId of memberIds) {
                if (memberId !== meta.userId) {
                  broadcastToUser(memberId, 'typing:update', {
                    chatId,
                    userId: meta.userId,
                    displayName: authCtx.user.displayName,
                    isTyping,
                  });
                }
              }
            } catch {
              // Ignore unauthorized typing probes
            }
            return;
          }

          // WebRTC 1-on-1 signaling verified via chat membership
          if (CALL_SIGNAL_EVENTS.has(parsed.event)) {
            const chatId = Number(parsed.data?.chatId);
            if (!Number.isInteger(chatId) || chatId <= 0) return;
            try {
              const { chat } = await requireChatMembership(chatId, meta.userId);
              if (chat.type !== 'direct' && chat.type !== 'secret') return;
              const memberIds = await getChatMemberUserIds(chatId);
              for (const peerId of memberIds) {
                if (peerId !== meta.userId) {
                  broadcastToUser(peerId, parsed.event, {
                    ...parsed.data,
                    chatId,
                    fromUserId: meta.userId,
                    fromDisplayName: authCtx.user.displayName,
                    fromAvatarUrl: authCtx.user.avatarUrl,
                  });
                }
              }
            } catch {
              // Ignore unauthorized call signaling
            }
          }
        } catch {
          // Ignore malformed WS payloads
        }
      });

      ws.on('close', async () => {
        const set = socketsByUser.get(meta.userId);
        if (set) {
          set.delete(meta);
          if (set.size === 0) {
            socketsByUser.delete(meta.userId);
            await db
              .update(users)
              .set({ isOnline: false, lastSeenAt: new Date() })
              .where(eq(users.id, meta.userId))
              .catch(() => {});
          }
        }
        if (socketsBySession.get(meta.sessionId) === meta) {
          socketsBySession.delete(meta.sessionId);
        }
      });
    } catch {
      ws.close(1011, 'Socket initialization error');
    }
  });

  // --- Auth, OTP Challenge & Multi-Device JWT Session Endpoints ---
  app.post('/api/auth/session', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const idToken = bearerToken || (typeof req.body?.idToken === 'string' ? req.body.idToken : '');

      if (!idToken) {
        return res.status(400).json({ error: 'Firebase ID token is required.' });
      }

      const result = await createDeviceSessionFromFirebaseToken({
        idToken,
        deviceName: typeof req.body?.deviceName === 'string' ? req.body.deviceName : undefined,
        platform: typeof req.body?.platform === 'string' ? req.body.platform : undefined,
        ipAddress: extractClientIp(req),
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
      });

      res.json(result);
    } catch (err) {
      console.error('Auth session creation error:', err);
      res.status(401).json({ error: 'Unable to authenticate Firebase token.' });
    }
  });

  app.post('/api/auth/logout', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      await revokeUserSession(req.auth!.user.id, req.auth!.sessionId);
      disconnectSessionSocket(req.auth!.sessionId);
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/auth/otp/request', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const destination =
        typeof req.body?.destination === 'string' && req.body.destination.trim()
          ? req.body.destination.trim()
          : req.auth!.user.email;
      const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose : 'device_verify';
      const { challenge, code } = await createOtpChallenge(req.auth!.user.id, destination, purpose);
      // In preview without SMTP configured, deliver OTP notice via Saved Messages/response metadata safely
      res.json({ challenge, previewCode: code });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/auth/otp/verify', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      if (!challengeId || !code) {
        return res.status(400).json({ error: 'Challenge ID and code are required.' });
      }
      const verified = await verifyOtpChallenge(req.auth!.user.id, challengeId, code);
      res.json({ verified });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/me', requireSession, async (req: AuthRequest, res: Response) => {
    res.json({
      user: req.auth!.user,
      sessionId: req.auth!.sessionId,
    });
  });

  app.patch('/api/me', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const updated = await updateUserProfile(req.auth!.user.id, {
        displayName: req.body?.displayName,
        username: req.body?.username,
        bio: req.body?.bio,
        preferredTheme: req.body?.preferredTheme,
        preferredWallpaper: req.body?.preferredWallpaper,
        twoFaEnabled: req.body?.twoFaEnabled,
        twoFaHint: req.body?.twoFaHint,
      });
      res.json({ user: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Active Sessions Manager ---
  app.get('/api/sessions', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const sessions = await getUserSessions(req.auth!.user.id, req.auth!.sessionId);
      res.json({ sessions });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/sessions/:sessionId', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const targetId = String(req.params.sessionId || '');
      if (!targetId) {
        return res.status(400).json({ error: 'Session ID is required.' });
      }
      await revokeUserSession(req.auth!.user.id, targetId);
      disconnectSessionSocket(targetId);
      res.json({ ok: true, revokedSessionId: targetId });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/sessions/revoke-others', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const revokedIds = await revokeOtherUserSessions(req.auth!.user.id, req.auth!.sessionId);
      for (const sid of revokedIds) {
        disconnectSessionSocket(sid);
      }
      res.json({ ok: true, revokedIds });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Directory Search ---
  app.get('/api/users/search', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const usersList = await searchDirectoryUsers(q, req.auth!.user.id);
      res.json({ users: usersList });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Folders ---
  app.get('/api/folders', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const folders = await listUserFolders(req.auth!.user.id);
      res.json({ folders });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/folders', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const filterType = typeof req.body?.filterType === 'string' ? req.body.filterType : 'all';
      if (!name.trim()) {
        return res.status(400).json({ error: 'Folder name is required.' });
      }
      const folder = await createUserFolder(req.auth!.user.id, name, filterType);
      res.status(201).json({ folder });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/folders/:folderId', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const folderId = parsePositiveInt(req.params.folderId);
      if (!folderId) return res.status(400).json({ error: 'Invalid folder ID.' });
      await deleteUserFolder(req.auth!.user.id, folderId);
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Chats, Supergroups, Broadcast Channels, Secret Chats ---
  app.get('/api/chats', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatsList = await listUserChats(req.auth!.user.id);
      res.json({ chats: chatsList });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/chats/discover', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const rooms = await discoverPublicRooms(req.auth!.user.id);
      res.json({ rooms });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/chats', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const type = req.body?.type;
      if (type === 'direct' || type === 'secret') {
        const targetUserId = parsePositiveInt(String(req.body?.targetUserId || ''));
        if (!targetUserId) {
          return res.status(400).json({ error: 'Valid target user ID is required.' });
        }
        const selfDestructSeconds = Number(req.body?.selfDestructSeconds || 30);
        const result = await createDirectOrSecretChat(
          req.auth!.user.id,
          targetUserId,
          type,
          selfDestructSeconds
        );
        if (result.created) {
          broadcastToUser(targetUserId, 'chat:created', { chatId: result.chatId });
          broadcastToUser(req.auth!.user.id, 'chat:created', { chatId: result.chatId });
        }
        return res.status(201).json(result);
      }

      if (type === 'supergroup' || type === 'channel') {
        const room = await createGroupOrChannel(req.auth!.user.id, {
          type,
          title: typeof req.body?.title === 'string' ? req.body.title : '',
          username: typeof req.body?.username === 'string' ? req.body.username : undefined,
          description: typeof req.body?.description === 'string' ? req.body.description : undefined,
          isForumEnabled: Boolean(req.body?.isForumEnabled),
          slowModeSeconds: Number(req.body?.slowModeSeconds || 0),
          signAdminMessages: req.body?.signAdminMessages !== false,
        });
        broadcastToUser(req.auth!.user.id, 'chat:created', { chatId: room.id });
        return res.status(201).json({ chatId: room.id, chat: room });
      }

      return res.status(400).json({ error: 'Unsupported chat type.' });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/chats/:chatId/settings', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const updated = await updateChatSettings(chatId, req.auth!.user.id, {
        title: req.body?.title,
        description: req.body?.description,
        slowModeSeconds:
          typeof req.body?.slowModeSeconds === 'number' ? req.body.slowModeSeconds : undefined,
        isForumEnabled:
          typeof req.body?.isForumEnabled === 'boolean' ? req.body.isForumEnabled : undefined,
        signAdminMessages:
          typeof req.body?.signAdminMessages === 'boolean'
            ? req.body.signAdminMessages
            : undefined,
      });
      await broadcastToChat(chatId, 'chat:created', { chatId });
      res.json({ chat: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch(
    '/api/chats/:chatId/members/:targetUserId',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const targetUserId = parsePositiveInt(req.params.targetUserId);
        if (!chatId || !targetUserId) return res.status(400).json({ error: 'Invalid IDs.' });
        const updated = await updateChatMemberPermissions(
          chatId,
          req.auth!.user.id,
          targetUserId,
          {
            role: req.body?.role,
            canPost: typeof req.body?.canPost === 'boolean' ? req.body.canPost : undefined,
            canPin: typeof req.body?.canPin === 'boolean' ? req.body.canPin : undefined,
            canDeleteOthers:
              typeof req.body?.canDeleteOthers === 'boolean'
                ? req.body.canDeleteOthers
                : undefined,
          }
        );
        await broadcastToChat(chatId, 'chat:created', { chatId });
        res.json({ member: updated });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post('/api/chats/:chatId/join', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const chat = await joinPublicRoom(chatId, req.auth!.user.id);
      broadcastToUser(req.auth!.user.id, 'chat:created', { chatId: chat.id });
      res.json({ chat });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/chats/:chatId/members', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const members = await getChatMembersList(chatId, req.auth!.user.id);
      res.json({ members });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/chats/:chatId/topics', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const topics = await listForumTopics(chatId, req.auth!.user.id);
      res.json({ topics });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/chats/:chatId/topics', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      if (!title.trim()) return res.status(400).json({ error: 'Topic title is required.' });
      const topic = await createForumTopic(
        chatId,
        req.auth!.user.id,
        title,
        typeof req.body?.iconColor === 'string' ? req.body.iconColor : undefined
      );
      await broadcastToChat(chatId, 'topic:created', { chatId, topic });
      res.status(201).json({ topic });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Messages, Channel Comments, Views & Real-Time Delta Sync ---
  app.get('/api/chats/:chatId/messages', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });

      const beforeSeq = parsePositiveInt(
        typeof req.query.beforeSeq === 'string' ? req.query.beforeSeq : undefined
      );
      const afterSeq =
        typeof req.query.afterSeq === 'string' && req.query.afterSeq !== ''
          ? Number(req.query.afterSeq)
          : undefined;
      const topicId = parsePositiveInt(
        typeof req.query.topicId === 'string' ? req.query.topicId : undefined
      );
      const searchQuery = typeof req.query.q === 'string' ? req.query.q : undefined;
      const limit = parsePositiveInt(typeof req.query.limit === 'string' ? req.query.limit : undefined);

      const data = await listChatMessages(chatId, req.auth!.user.id, {
        beforeSeq: beforeSeq ?? undefined,
        afterSeq: typeof afterSeq === 'number' && !Number.isNaN(afterSeq) ? afterSeq : undefined,
        topicId: topicId ?? undefined,
        searchQuery,
        limit: limit ?? 60,
      });

      res.json(data);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/chats/:chatId/messages', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });

      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      const { message, deduplicated } = await createChatMessage(chatId, req.auth!.user.id, {
        content,
        clientMutationId:
          typeof req.body?.clientMutationId === 'string' ? req.body.clientMutationId : undefined,
        topicId:
          typeof req.body?.topicId === 'number' && Number.isInteger(req.body.topicId)
            ? req.body.topicId
            : null,
        replyToMessageId:
          typeof req.body?.replyToMessageId === 'number' &&
          Number.isInteger(req.body.replyToMessageId)
            ? req.body.replyToMessageId
            : null,
        mediaFileId: typeof req.body?.mediaFileId === 'string' ? req.body.mediaFileId : null,
        isSilent: Boolean(req.body?.isSilent),
        messageType: typeof req.body?.messageType === 'string' ? req.body.messageType : 'text',
      });

      if (!deduplicated) {
        await broadcastToChat(chatId, 'message:created', { chatId, message });

        // Handle bot /commands automatically if sent inside a bot conversation
        if (content.trim().startsWith('/')) {
          const botReply = await dispatchBotInteraction({
            chatId,
            userId: req.auth!.user.id,
            commandText: content.trim(),
          });
          if (botReply) {
            await broadcastToChat(chatId, 'message:created', { chatId, message: botReply });
          }
        }
      }

      res.status(deduplicated ? 200 : 201).json({ message, deduplicated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/chats/:chatId/messages/view', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const ids = Array.isArray(req.body?.messageIds) ? req.body.messageIds.map(Number) : [];
      const updated = await incrementChannelMessageViews(chatId, req.auth!.user.id, ids);
      res.json({ updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get(
    '/api/chats/:chatId/messages/:messageId/comments',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const messageId = parsePositiveInt(req.params.messageId);
        if (!chatId || !messageId) return res.status(400).json({ error: 'Invalid IDs.' });
        const data = await listChatMessages(chatId, req.auth!.user.id, {
          threadRootMessageId: messageId,
          limit: 100,
        });
        res.json(data);
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post(
    '/api/chats/:chatId/messages/:messageId/comments',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const messageId = parsePositiveInt(req.params.messageId);
        if (!chatId || !messageId) return res.status(400).json({ error: 'Invalid IDs.' });
        const { message } = await createChatMessage(chatId, req.auth!.user.id, {
          content: typeof req.body?.content === 'string' ? req.body.content : '',
          threadRootMessageId: messageId,
          messageType: 'text',
        });
        await broadcastToChat(chatId, 'comment:created', {
          chatId,
          rootMessageId: messageId,
          comment: message,
        });
        res.status(201).json({ comment: message });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.patch(
    '/api/chats/:chatId/messages/:messageId',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const messageId = parsePositiveInt(req.params.messageId);
        if (!chatId || !messageId) return res.status(400).json({ error: 'Invalid IDs.' });

        const updated = await editChatMessage(
          chatId,
          messageId,
          req.auth!.user.id,
          typeof req.body?.content === 'string' ? req.body.content : '',
          typeof req.body?.expectedEditVersion === 'number'
            ? req.body.expectedEditVersion
            : undefined
        );

        await broadcastToChat(chatId, 'message:updated', { chatId, message: updated });
        res.json({ message: updated });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.delete(
    '/api/chats/:chatId/messages/:messageId',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const messageId = parsePositiveInt(req.params.messageId);
        if (!chatId || !messageId) return res.status(400).json({ error: 'Invalid IDs.' });

        const updated = await deleteChatMessage(chatId, messageId, req.auth!.user.id);
        await broadcastToChat(chatId, 'message:deleted', { chatId, message: updated });
        res.json({ message: updated });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post(
    '/api/chats/:chatId/messages/:messageId/react',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        const messageId = parsePositiveInt(req.params.messageId);
        if (!chatId || !messageId) return res.status(400).json({ error: 'Invalid IDs.' });

        const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
        const updated = await toggleMessageReaction(chatId, messageId, req.auth!.user.id, emoji);
        await broadcastToChat(chatId, 'message:reacted', {
          chatId,
          messageId: updated.id,
          reactions: updated.reactions,
        });
        res.json({ message: updated });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post(
    '/api/chats/:chatId/messages/:messageId/callback',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const chatId = parsePositiveInt(req.params.chatId);
        if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
        const callbackData = typeof req.body?.callbackData === 'string' ? req.body.callbackData : '';
        if (!callbackData) return res.status(400).json({ error: 'Callback data required.' });
        const botReply = await dispatchBotInteraction({
          chatId,
          userId: req.auth!.user.id,
          callbackData,
        });
        if (botReply) {
          await broadcastToChat(chatId, 'message:created', { chatId, message: botReply });
        }
        res.json({ message: botReply });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post('/api/chats/:chatId/read', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      const seq = Number(req.body?.seq || 0);
      if (!chatId || !Number.isInteger(seq) || seq < 0) {
        return res.status(400).json({ error: 'Valid chat ID and sequence required.' });
      }
      const updated = await markChatAsRead(chatId, req.auth!.user.id, seq);
      await broadcastToChat(chatId, 'chat:read', {
        chatId,
        userId: req.auth!.user.id,
        lastReadSeq: updated.lastReadSeq,
      });
      res.json({ lastReadSeq: updated.lastReadSeq });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/chats/:chatId/pin', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(req.params.chatId);
      if (!chatId) return res.status(400).json({ error: 'Invalid chat ID.' });
      const messageId =
        req.body?.messageId === null
          ? null
          : parsePositiveInt(String(req.body?.messageId || ''));
      const updated = await pinChatMessage(chatId, req.auth!.user.id, messageId);
      await broadcastToChat(chatId, 'chat:pinned', {
        chatId,
        pinnedMessageId: updated.pinnedMessageId,
      });
      res.json({ chat: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Chunked Media Upload & Voice Note Streaming ---
  app.post('/api/media/init', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const chatId = parsePositiveInt(String(req.body?.chatId || ''));
      if (!chatId) return res.status(400).json({ error: 'Valid chatId is required.' });
      const file = await initChunkedMediaUpload(chatId, req.auth!.user.id, {
        fileName: typeof req.body?.fileName === 'string' ? req.body.fileName : 'attachment',
        mimeType:
          typeof req.body?.mimeType === 'string'
            ? req.body.mimeType
            : 'application/octet-stream',
        totalSize: Number(req.body?.totalSize || 0),
        chunkCount: Number(req.body?.chunkCount || 0),
        durationSeconds: Number(req.body?.durationSeconds || 0),
        waveform: Array.isArray(req.body?.waveform) ? req.body.waveform.map(Number) : [],
      });
      res.status(201).json({ file });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.put(
    '/api/media/:fileId/chunk/:index',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const fileId = String(req.params.fileId || '');
        const chunkIndex = Number(req.params.index);
        if (!fileId || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
          return res.status(400).json({ error: 'Invalid file ID or chunk index.' });
        }
        const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
        const updated = await storeMediaChunk(fileId, req.auth!.user.id, chunkIndex, dataBase64);
        res.json({ file: updated });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.post(
    '/api/media/:fileId/complete',
    requireSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const fileId = String(req.params.fileId || '');
        const completed = await completeMediaUpload(fileId, req.auth!.user.id);
        res.json({ file: completed });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  app.get('/api/media/:fileId', async (req: Request, res: Response) => {
    try {
      const fileId = String(req.params.fileId || '');
      const uid = Number(req.query.uid || 0);
      const exp = Number(req.query.exp || 0);
      const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

      if (!verifyMediaAccessSignature(fileId, uid, exp, sig)) {
        return res.status(401).json({ error: 'Invalid or expired media access signature.' });
      }

      const assembled = await assembleMediaBuffer(fileId);
      if (!assembled) {
        return res.status(404).json({ error: 'Media file not found.' });
      }

      await requireChatMembership(assembled.file.chatId, uid);

      const safeMime =
        assembled.file.mimeType.startsWith('image/') ||
        assembled.file.mimeType.startsWith('audio/') ||
        assembled.file.mimeType.startsWith('video/')
          ? assembled.file.mimeType
          : 'application/octet-stream';

      res.setHeader('Content-Type', safeMime);
      res.setHeader('Content-Length', String(assembled.buffer.length));
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${assembled.file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
      );
      res.send(assembled.buffer);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Ephemeral Stories ---
  app.get('/api/stories', requireSession, async (_req: AuthRequest, res: Response) => {
    try {
      const activeStories = await listActiveStories();
      res.json({ stories: activeStories });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/stories', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const story = await createStory(req.auth!.user.id, {
        caption: typeof req.body?.caption === 'string' ? req.body.caption : '',
        bgGradient: typeof req.body?.bgGradient === 'string' ? req.body.bgGradient : undefined,
        privacy: typeof req.body?.privacy === 'string' ? req.body.privacy : undefined,
      });
      broadcastToAllOnline('story:created', { storyId: story.id });
      res.status(201).json({ story });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/stories/:storyId/view', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const storyId = parsePositiveInt(req.params.storyId);
      if (!storyId) return res.status(400).json({ error: 'Invalid story ID.' });
      const updated = await incrementStoryViews(storyId);
      res.json({ story: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Bot API & Webhook Studio ---
  app.get('/api/bots', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const botsList = await listBotsDirectory(req.auth!.user.id);
      res.json({ bots: botsList });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/bots', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const result = await createBotAccount(req.auth!.user.id, {
        username: typeof req.body?.username === 'string' ? req.body.username : '',
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : '',
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        webhookUrl: typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl : '',
        commands: Array.isArray(req.body?.commands) ? req.body.commands : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/bots/:botId', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const botId = parsePositiveInt(req.params.botId);
      if (!botId) return res.status(400).json({ error: 'Invalid bot ID.' });
      await deleteBotAccount(botId, req.auth!.user.id);
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/bots/:botId/chat', requireSession, async (req: AuthRequest, res: Response) => {
    try {
      const botId = parsePositiveInt(req.params.botId);
      if (!botId) return res.status(400).json({ error: 'Invalid bot ID.' });
      const result = await openBotConversation(req.auth!.user.id, botId);
      broadcastToUser(req.auth!.user.id, 'chat:created', { chatId: result.chatId });
      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // External Developer Bot API endpoint authenticated by Bot Token
  app.post('/api/bot/:botToken/sendMessage', async (req: Request, res: Response) => {
    try {
      const botToken = String(req.params.botToken || '');
      const bot = await authenticateBotToken(botToken);
      if (!bot) return res.status(401).json({ error: 'Invalid bot token.' });

      const chatId = parsePositiveInt(String(req.body?.chatId || ''));
      if (!chatId) return res.status(400).json({ error: 'Valid chatId is required.' });

      const { message } = await createChatMessage(chatId, bot.ownerId, {
        content: typeof req.body?.text === 'string' ? req.body.text : '',
        messageType: 'bot',
        viaBotId: bot.id,
        inlineKeyboard: Array.isArray(req.body?.inlineKeyboard) ? req.body.inlineKeyboard : null,
      });

      await broadcastToChat(chatId, 'message:created', { chatId, message });
      res.status(201).json({ ok: true, message });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // --- Vite / Static Frontend Serving ---
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TeleCloud server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
