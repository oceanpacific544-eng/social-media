import crypto from 'node:crypto';
import {
  and,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { db } from './index.ts';
import {
  bots,
  chatFolders,
  chatMembers,
  chats,
  forumTopics,
  mediaChunks,
  mediaFiles,
  messages,
  otpChallenges,
  stories,
  userSessions,
  users,
  type BotCommandItem,
  type InlineButton,
} from './schema.ts';
import { signMediaAccessUrl } from '../lib/mediaTokens.ts';
import { validateSafeWebhookUrl } from '../lib/ssrf.ts';

export class ForbiddenError extends Error {
  statusCode = 403;
}
export class NotFoundError extends Error {
  statusCode = 404;
}
export class ConflictError extends Error {
  statusCode = 409;
  latestData?: unknown;
  constructor(message: string, latestData?: unknown) {
    super(message);
    this.latestData = latestData;
  }
}
export class BadRequestError extends Error {
  statusCode = 400;
}

export async function requireChatMembership(chatId: number, userId: number) {
  try {
    const rows = await db
      .select({
        member: chatMembers,
        chat: chats,
      })
      .from(chatMembers)
      .innerJoin(chats, eq(chatMembers.chatId, chats.id))
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)))
      .limit(1);

    if (rows.length === 0) {
      throw new ForbiddenError('Access denied: you are not a member of this conversation.');
    }
    return rows[0];
  } catch (error) {
    if (error instanceof ForbiddenError) throw error;
    console.error('Membership lookup failed:', error);
    throw new Error('Failed to verify chat permissions.', { cause: error });
  }
}

export async function getUserSessions(userId: number, currentSessionId: string) {
  try {
    const now = new Date();
    const rows = await db
      .select({
        id: userSessions.id,
        deviceName: userSessions.deviceName,
        platform: userSessions.platform,
        ipAddress: userSessions.ipAddress,
        location: userSessions.location,
        lastActiveAt: userSessions.lastActiveAt,
        createdAt: userSessions.createdAt,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now)
        )
      )
      .orderBy(desc(userSessions.lastActiveAt));

    return rows.map((row) => ({
      ...row,
      isCurrent: row.id === currentSessionId,
    }));
  } catch (error) {
    console.error('Failed to list user sessions:', error);
    throw new Error('Failed to load active sessions.', { cause: error });
  }
}

export async function revokeUserSession(userId: number, targetSessionId: string) {
  try {
    const updated = await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userSessions.id, targetSessionId),
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt)
        )
      )
      .returning({ id: userSessions.id });

    if (updated.length === 0) {
      throw new NotFoundError('Session not found or already terminated.');
    }
    return updated[0];
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    console.error('Failed to revoke session:', error);
    throw new Error('Failed to terminate device session.', { cause: error });
  }
}

export async function revokeOtherUserSessions(userId: number, currentSessionId: string) {
  try {
    const revoked = await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userSessions.userId, userId),
          ne(userSessions.id, currentSessionId),
          isNull(userSessions.revokedAt)
        )
      )
      .returning({ id: userSessions.id });

    return revoked.map((r) => r.id);
  } catch (error) {
    console.error('Failed to revoke other sessions:', error);
    throw new Error('Failed to terminate other sessions.', { cause: error });
  }
}

export async function createOtpChallenge(userId: number, destination: string, purpose = 'device_verify') {
  try {
    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const [challenge] = await db
      .insert(otpChallenges)
      .values({
        userId,
        destination: destination.trim().slice(0, 120),
        codeHash,
        purpose,
        expiresAt,
      })
      .returning({
        id: otpChallenges.id,
        destination: otpChallenges.destination,
        purpose: otpChallenges.purpose,
        expiresAt: otpChallenges.expiresAt,
      });

    return { challenge, code };
  } catch (error) {
    console.error('Failed to create OTP challenge:', error);
    throw new Error('Failed to create verification challenge.', { cause: error });
  }
}

export async function verifyOtpChallenge(userId: number, challengeId: string, code: string) {
  try {
    const rows = await db
      .select()
      .from(otpChallenges)
      .where(and(eq(otpChallenges.id, challengeId), eq(otpChallenges.userId, userId)))
      .limit(1);

    if (rows.length === 0) throw new NotFoundError('Verification challenge not found.');
    const row = rows[0];

    if (row.verifiedAt) throw new BadRequestError('Challenge already verified.');
    if (row.expiresAt < new Date()) throw new BadRequestError('Verification code expired.');
    if (row.attempts >= 5) throw new ForbiddenError('Too many failed attempts.');

    const candidateHash = crypto.createHash('sha256').update(code.trim()).digest('hex');
    if (candidateHash !== row.codeHash) {
      await db
        .update(otpChallenges)
        .set({ attempts: row.attempts + 1 })
        .where(eq(otpChallenges.id, row.id));
      throw new BadRequestError('Incorrect verification code.');
    }

    const [verified] = await db
      .update(otpChallenges)
      .set({ verifiedAt: new Date() })
      .where(eq(otpChallenges.id, row.id))
      .returning({ id: otpChallenges.id, verifiedAt: otpChallenges.verifiedAt });

    return verified;
  } catch (error) {
    if (
      error instanceof NotFoundError ||
      error instanceof BadRequestError ||
      error instanceof ForbiddenError
    ) {
      throw error;
    }
    console.error('OTP verification failed:', error);
    throw new Error('Verification failed.', { cause: error });
  }
}

export async function updateUserProfile(
  userId: number,
  updates: {
    displayName?: string;
    username?: string;
    bio?: string;
    preferredTheme?: string;
    preferredWallpaper?: string;
    twoFaEnabled?: boolean;
    twoFaHint?: string;
  }
) {
  try {
    const patch: Partial<typeof users.$inferInsert> = {};
    if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
      patch.displayName = updates.displayName.trim().slice(0, 64);
    }
    if (typeof updates.username === 'string') {
      const cleanHandle = updates.username
        .trim()
        .toLowerCase()
        .replace(/^@+/, '')
        .replace(/[^a-z0-9_]/g, '');
      if (cleanHandle.length < 3) {
        throw new BadRequestError('Username must be at least 3 alphanumeric or underscore characters.');
      }
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, cleanHandle), ne(users.id, userId)))
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictError('That @username is already taken.');
      }
      patch.username = cleanHandle;
    }
    if (typeof updates.bio === 'string') {
      patch.bio = updates.bio.trim().slice(0, 200);
    }
    if (updates.preferredTheme === 'light' || updates.preferredTheme === 'dark') {
      patch.preferredTheme = updates.preferredTheme;
    }
    if (
      updates.preferredWallpaper === 'alpine' ||
      updates.preferredWallpaper === 'botanical' ||
      updates.preferredWallpaper === 'neutral'
    ) {
      patch.preferredWallpaper = updates.preferredWallpaper;
    }
    if (typeof updates.twoFaEnabled === 'boolean') {
      patch.twoFaEnabled = updates.twoFaEnabled;
    }
    if (typeof updates.twoFaHint === 'string') {
      patch.twoFaHint = updates.twoFaHint.trim().slice(0, 80);
    }

    const updated = await db.update(users).set(patch).where(eq(users.id, userId)).returning();
    return updated[0];
  } catch (error) {
    if (error instanceof BadRequestError || error instanceof ConflictError) throw error;
    console.error('Failed to update user profile:', error);
    throw new Error('Failed to update profile.', { cause: error });
  }
}

export async function searchDirectoryUsers(query: string, excludeUserId: number) {
  try {
    const clean = query.trim().replace(/^@/, '');
    const baseQuery = db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        bio: users.bio,
        avatarUrl: users.avatarUrl,
        isOnline: users.isOnline,
        lastSeenAt: users.lastSeenAt,
      })
      .from(users);

    if (!clean) {
      return await baseQuery.where(ne(users.id, excludeUserId)).limit(20);
    }

    const pattern = `%${clean}%`;
    return await baseQuery
      .where(
        and(
          ne(users.id, excludeUserId),
          or(
            ilike(users.username, pattern),
            ilike(users.displayName, pattern),
            ilike(users.email, pattern)
          )
        )
      )
      .limit(20);
  } catch (error) {
    console.error('Directory search failed:', error);
    throw new Error('Failed to search users.', { cause: error });
  }
}

export async function listUserFolders(userId: number) {
  try {
    return await db
      .select()
      .from(chatFolders)
      .where(eq(chatFolders.userId, userId))
      .orderBy(chatFolders.sortOrder, chatFolders.id);
  } catch (error) {
    console.error('Failed to list chat folders:', error);
    throw new Error('Failed to load chat folders.', { cause: error });
  }
}

export async function createUserFolder(userId: number, name: string, filterType: string) {
  try {
    const existing = await listUserFolders(userId);
    const [folder] = await db
      .insert(chatFolders)
      .values({
        userId,
        name: name.trim().slice(0, 24),
        filterType,
        sortOrder: existing.length,
      })
      .returning();
    return folder;
  } catch (error) {
    console.error('Failed to create folder:', error);
    throw new Error('Failed to create chat folder.', { cause: error });
  }
}

export async function deleteUserFolder(userId: number, folderId: number) {
  try {
    const deleted = await db
      .delete(chatFolders)
      .where(and(eq(chatFolders.id, folderId), eq(chatFolders.userId, userId)))
      .returning({ id: chatFolders.id });
    if (deleted.length === 0) {
      throw new NotFoundError('Folder not found.');
    }
    return deleted[0];
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    console.error('Failed to delete folder:', error);
    throw new Error('Failed to delete folder.', { cause: error });
  }
}

export async function listUserChats(userId: number) {
  try {
    const memberships = await db
      .select({
        chat: chats,
        member: chatMembers,
      })
      .from(chatMembers)
      .innerJoin(chats, eq(chatMembers.chatId, chats.id))
      .where(eq(chatMembers.userId, userId))
      .orderBy(desc(chatMembers.isPinned), desc(chats.updatedAt));

    if (memberships.length === 0) return [];

    const chatIds = memberships.map((m) => m.chat.id);

    const allMembers = await db
      .select({
        chatId: chatMembers.chatId,
        userId: chatMembers.userId,
        lastReadSeq: chatMembers.lastReadSeq,
        user: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          isOnline: users.isOnline,
          lastSeenAt: users.lastSeenAt,
        },
      })
      .from(chatMembers)
      .innerJoin(users, eq(chatMembers.userId, users.id))
      .where(inArray(chatMembers.chatId, chatIds));

    const recentMessages = await db
      .select({
        id: messages.id,
        chatId: messages.chatId,
        seq: messages.seq,
        senderId: messages.senderId,
        content: messages.content,
        messageType: messages.messageType,
        deletedForEveryone: messages.deletedForEveryone,
        createdAt: messages.createdAt,
        expiresAt: messages.expiresAt,
      })
      .from(messages)
      .where(
        and(
          inArray(messages.chatId, chatIds),
          isNull(messages.threadRootMessageId),
          or(isNull(messages.expiresAt), gt(messages.expiresAt, new Date()))
        )
      )
      .orderBy(desc(messages.seq));

    const latestByChat = new Map<number, (typeof recentMessages)[number]>();
    for (const msg of recentMessages) {
      if (!latestByChat.has(msg.chatId)) {
        latestByChat.set(msg.chatId, msg);
      }
    }

    const membersByChat = new Map<number, typeof allMembers>();
    for (const m of allMembers) {
      const list = membersByChat.get(m.chatId) || [];
      list.push(m);
      membersByChat.set(m.chatId, list);
    }

    return memberships.map(({ chat, member }) => {
      const chatRoster = membersByChat.get(chat.id) || [];
      const peerMember =
        chat.type === 'direct' || chat.type === 'secret'
          ? chatRoster.find((r) => r.userId !== userId)
          : undefined;
      const maxPeerReadSeq = chatRoster
        .filter((r) => r.userId !== userId)
        .reduce((acc, r) => Math.max(acc, r.lastReadSeq), 0);

      const latestMsg = latestByChat.get(chat.id) || null;
      const unreadCount = Math.max(0, chat.lastMessageSeq - member.lastReadSeq);

      return {
        ...chat,
        title: peerMember ? peerMember.user.displayName : chat.title,
        avatarUrl: peerMember ? peerMember.user.avatarUrl : chat.avatarUrl,
        peerUser: peerMember ? peerMember.user : null,
        memberCount: chatRoster.length,
        membership: {
          role: member.role,
          canPost: member.canPost,
          canPin: member.canPin,
          canDeleteOthers: member.canDeleteOthers,
          lastReadSeq: member.lastReadSeq,
          isMuted: member.isMuted,
          isPinned: member.isPinned,
        },
        maxPeerReadSeq,
        unreadCount,
        lastMessage: latestMsg,
      };
    });
  } catch (error) {
    console.error('Failed to list user chats:', error);
    throw new Error('Failed to load conversations.', { cause: error });
  }
}

export async function createDirectOrSecretChat(
  userId: number,
  targetUserId: number,
  type: 'direct' | 'secret',
  selfDestructSeconds = 0
) {
  try {
    if (userId === targetUserId) {
      throw new BadRequestError('Use Saved Messages for personal cloud notes.');
    }

    const targetRows = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (targetRows.length === 0) {
      throw new NotFoundError('Target user does not exist.');
    }

    if (type === 'direct') {
      const myDirects = await db
        .select({ chatId: chatMembers.chatId })
        .from(chatMembers)
        .innerJoin(chats, eq(chatMembers.chatId, chats.id))
        .where(and(eq(chatMembers.userId, userId), eq(chats.type, 'direct')));

      if (myDirects.length > 0) {
        const myDirectIds = myDirects.map((d) => d.chatId);
        const shared = await db
          .select({ chatId: chatMembers.chatId })
          .from(chatMembers)
          .where(
            and(
              inArray(chatMembers.chatId, myDirectIds),
              eq(chatMembers.userId, targetUserId)
            )
          )
          .limit(1);

        if (shared.length > 0) {
          return { chatId: shared[0].chatId, created: false };
        }
      }
    }

    const result = await db.transaction(async (tx) => {
      const [createdChat] = await tx
        .insert(chats)
        .values({
          type,
          title: targetRows[0].displayName,
          ownerId: userId,
          selfDestructSeconds: type === 'secret' ? Math.max(5, selfDestructSeconds || 30) : 0,
          lastMessageSeq: 1,
        })
        .returning();

      await tx.insert(chatMembers).values([
        {
          chatId: createdChat.id,
          userId,
          role: 'owner',
          canPost: true,
          canPin: true,
          canDeleteOthers: true,
          lastReadSeq: 1,
        },
        {
          chatId: createdChat.id,
          userId: targetUserId,
          role: 'member',
          canPost: true,
          canPin: true,
          canDeleteOthers: false,
          lastReadSeq: 0,
        },
      ]);

      await tx.insert(messages).values({
        chatId: createdChat.id,
        senderId: userId,
        seq: 1,
        clientMutationId: `init-chat-${createdChat.id}`,
        content:
          type === 'secret'
            ? `Secret chat started with ${createdChat.selfDestructSeconds}s self-destruct timer.`
            : 'Cloud conversation initialized.',
        messageType: 'system',
      });

      return { chatId: createdChat.id, created: true };
    });

    return result;
  } catch (error) {
    if (error instanceof BadRequestError || error instanceof NotFoundError) throw error;
    console.error('Failed to create direct/secret chat:', error);
    throw new Error('Failed to start conversation.', { cause: error });
  }
}

export async function createGroupOrChannel(
  userId: number,
  params: {
    type: 'supergroup' | 'channel';
    title: string;
    username?: string;
    description?: string;
    isForumEnabled?: boolean;
    slowModeSeconds?: number;
    signAdminMessages?: boolean;
  }
) {
  try {
    const cleanTitle = params.title.trim().slice(0, 80);
    if (!cleanTitle) {
      throw new BadRequestError('Title is required.');
    }

    let cleanUsername: string | null = null;
    if (params.username && params.username.trim()) {
      cleanUsername = params.username
        .trim()
        .toLowerCase()
        .replace(/^@+/, '')
        .replace(/[^a-z0-9_]/g, '');
      if (cleanUsername.length < 3) {
        throw new BadRequestError('Public handle must be at least 3 characters.');
      }
      const taken = await db
        .select({ id: chats.id })
        .from(chats)
        .where(eq(chats.username, cleanUsername))
        .limit(1);
      if (taken.length > 0) {
        throw new ConflictError('That public @handle is already in use.');
      }
    }

    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(chats)
        .values({
          type: params.type,
          title: cleanTitle,
          username: cleanUsername,
          description: (params.description || '').trim().slice(0, 280),
          ownerId: userId,
          isForumEnabled: params.type === 'supergroup' ? Boolean(params.isForumEnabled) : false,
          slowModeSeconds: params.type === 'supergroup' ? Math.max(0, params.slowModeSeconds || 0) : 0,
          signAdminMessages: params.signAdminMessages !== false,
          lastMessageSeq: 1,
        })
        .returning();

      await tx.insert(chatMembers).values({
        chatId: created.id,
        userId,
        role: 'owner',
        canPost: true,
        canPin: true,
        canDeleteOthers: true,
        lastReadSeq: 1,
      });

      let defaultTopicId: number | null = null;
      if (created.isForumEnabled) {
        const [topic] = await tx
          .insert(forumTopics)
          .values({
            chatId: created.id,
            title: 'General',
            iconColor: '#0EA5E9',
            createdById: userId,
          })
          .returning();
        defaultTopicId = topic.id;
      }

      await tx.insert(messages).values({
        chatId: created.id,
        topicId: defaultTopicId,
        senderId: userId,
        seq: 1,
        clientMutationId: `init-room-${created.id}`,
        content:
          params.type === 'channel'
            ? `Broadcast channel "${cleanTitle}" created.`
            : `Supergroup "${cleanTitle}" created.`,
        messageType: 'system',
      });

      return created;
    });
  } catch (error) {
    if (error instanceof BadRequestError || error instanceof ConflictError) throw error;
    console.error('Failed to create group/channel:', error);
    throw new Error('Failed to create room.', { cause: error });
  }
}

export async function updateChatSettings(
  chatId: number,
  userId: number,
  updates: {
    title?: string;
    description?: string;
    slowModeSeconds?: number;
    isForumEnabled?: boolean;
    signAdminMessages?: boolean;
  }
) {
  const { chat, member } = await requireChatMembership(chatId, userId);
  if (member.role !== 'owner' && member.role !== 'admin') {
    throw new ForbiddenError('Only group or channel administrators can update settings.');
  }

  try {
    const patch: Partial<typeof chats.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (typeof updates.title === 'string' && updates.title.trim()) {
      patch.title = updates.title.trim().slice(0, 80);
    }
    if (typeof updates.description === 'string') {
      patch.description = updates.description.trim().slice(0, 280);
    }
    if (typeof updates.slowModeSeconds === 'number' && chat.type === 'supergroup') {
      patch.slowModeSeconds = Math.max(0, Math.min(3600, updates.slowModeSeconds));
    }
    if (typeof updates.isForumEnabled === 'boolean' && chat.type === 'supergroup') {
      patch.isForumEnabled = updates.isForumEnabled;
    }
    if (typeof updates.signAdminMessages === 'boolean' && chat.type === 'channel') {
      patch.signAdminMessages = updates.signAdminMessages;
    }

    const [updated] = await db
      .update(chats)
      .set(patch)
      .where(eq(chats.id, chatId))
      .returning();

    return updated;
  } catch (error) {
    console.error('Failed to update chat settings:', error);
    throw new Error('Failed to update conversation settings.', { cause: error });
  }
}

export async function updateChatMemberPermissions(
  chatId: number,
  actorUserId: number,
  targetUserId: number,
  updates: {
    role?: 'admin' | 'member' | 'subscriber';
    canPost?: boolean;
    canPin?: boolean;
    canDeleteOthers?: boolean;
  }
) {
  const { member: actor } = await requireChatMembership(chatId, actorUserId);
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new ForbiddenError('Only administrators can change member permissions.');
  }

  try {
    const targetRows = await db
      .select()
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetUserId)))
      .limit(1);

    if (targetRows.length === 0) throw new NotFoundError('Member not found.');
    if (targetRows[0].role === 'owner') {
      throw new ForbiddenError('Cannot modify owner permissions.');
    }

    const patch: Partial<typeof chatMembers.$inferInsert> = {};
    if (updates.role && ['admin', 'member', 'subscriber'].includes(updates.role)) {
      patch.role = updates.role;
    }
    if (typeof updates.canPost === 'boolean') patch.canPost = updates.canPost;
    if (typeof updates.canPin === 'boolean') patch.canPin = updates.canPin;
    if (typeof updates.canDeleteOthers === 'boolean') patch.canDeleteOthers = updates.canDeleteOthers;

    const [updated] = await db
      .update(chatMembers)
      .set(patch)
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetUserId)))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) throw error;
    console.error('Failed to update member permissions:', error);
    throw new Error('Failed to update member permissions.', { cause: error });
  }
}

export async function discoverPublicRooms(userId: number) {
  try {
    const publicChats = await db
      .select({
        id: chats.id,
        type: chats.type,
        title: chats.title,
        username: chats.username,
        description: chats.description,
        isForumEnabled: chats.isForumEnabled,
        createdAt: chats.createdAt,
      })
      .from(chats)
      .where(inArray(chats.type, ['supergroup', 'channel']))
      .orderBy(desc(chats.updatedAt))
      .limit(30);

    const myMemberships = await db
      .select({ chatId: chatMembers.chatId })
      .from(chatMembers)
      .where(eq(chatMembers.userId, userId));

    const joinedSet = new Set(myMemberships.map((m) => m.chatId));
    return publicChats.map((c) => ({
      ...c,
      isJoined: joinedSet.has(c.id),
    }));
  } catch (error) {
    console.error('Failed to discover rooms:', error);
    throw new Error('Failed to load public channels and groups.', { cause: error });
  }
}

export async function joinPublicRoom(chatId: number, userId: number) {
  try {
    const rows = await db.select().from(chats).where(eq(chats.id, chatId)).limit(1);
    if (rows.length === 0) throw new NotFoundError('Channel or supergroup not found.');
    const chat = rows[0];
    if (chat.type !== 'supergroup' && chat.type !== 'channel') {
      throw new ForbiddenError('Private conversations require an invitation.');
    }

    await db
      .insert(chatMembers)
      .values({
        chatId,
        userId,
        role: chat.type === 'channel' ? 'subscriber' : 'member',
        canPost: chat.type === 'supergroup',
        canPin: false,
        canDeleteOthers: false,
        lastReadSeq: chat.lastMessageSeq,
      })
      .onConflictDoNothing({ target: [chatMembers.chatId, chatMembers.userId] });

    return chat;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) throw error;
    console.error('Failed to join room:', error);
    throw new Error('Failed to join conversation.', { cause: error });
  }
}

export async function getChatMembersList(chatId: number, userId: number) {
  await requireChatMembership(chatId, userId);
  try {
    return await db
      .select({
        id: chatMembers.id,
        userId: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        isOnline: users.isOnline,
        lastSeenAt: users.lastSeenAt,
        role: chatMembers.role,
        canPost: chatMembers.canPost,
        canPin: chatMembers.canPin,
        canDeleteOthers: chatMembers.canDeleteOthers,
        lastReadSeq: chatMembers.lastReadSeq,
        joinedAt: chatMembers.joinedAt,
      })
      .from(chatMembers)
      .innerJoin(users, eq(chatMembers.userId, users.id))
      .where(eq(chatMembers.chatId, chatId))
      .orderBy(chatMembers.joinedAt);
  } catch (error) {
    console.error('Failed to fetch chat members:', error);
    throw new Error('Failed to load chat members.', { cause: error });
  }
}

export async function getChatMemberUserIds(chatId: number): Promise<number[]> {
  try {
    const rows = await db
      .select({ userId: chatMembers.userId })
      .from(chatMembers)
      .where(eq(chatMembers.chatId, chatId));
    return rows.map((r) => r.userId);
  } catch (error) {
    console.error('Failed to list member IDs:', error);
    return [];
  }
}

export async function listForumTopics(chatId: number, userId: number) {
  await requireChatMembership(chatId, userId);
  try {
    return await db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.chatId, chatId))
      .orderBy(forumTopics.id);
  } catch (error) {
    console.error('Failed to list forum topics:', error);
    throw new Error('Failed to load forum topics.', { cause: error });
  }
}

export async function createForumTopic(
  chatId: number,
  userId: number,
  title: string,
  iconColor = '#0EA5E9'
) {
  const { chat, member } = await requireChatMembership(chatId, userId);
  if (chat.type !== 'supergroup' || !chat.isForumEnabled) {
    throw new BadRequestError('Forum topics are only available in forum-enabled supergroups.');
  }
  if (!member.canPost) {
    throw new ForbiddenError('You do not have permission to create topics here.');
  }
  try {
    const [topic] = await db
      .insert(forumTopics)
      .values({
        chatId,
        title: title.trim().slice(0, 64),
        iconColor,
        createdById: userId,
      })
      .returning();
    return topic;
  } catch (error) {
    console.error('Failed to create forum topic:', error);
    throw new Error('Failed to create topic.', { cause: error });
  }
}

function formatMessageRow(
  msg: typeof messages.$inferSelect,
  sender: { id: number; username: string | null; displayName: string; avatarUrl: string | null } | null,
  bot: { id: number; username: string; displayName: string } | null,
  media: typeof mediaFiles.$inferSelect | null,
  viewerUserId: number
) {
  return {
    ...msg,
    sender: sender?.id ? sender : null,
    bot: bot?.id ? bot : null,
    media:
      media?.id && media.status === 'completed'
        ? {
            id: media.id,
            fileName: media.fileName,
            mimeType: media.mimeType,
            totalSize: media.totalSize,
            durationSeconds: media.durationSeconds,
            waveform: media.waveform,
            url: signMediaAccessUrl(media.id, viewerUserId),
          }
        : null,
  };
}

export async function listChatMessages(
  chatId: number,
  userId: number,
  options: {
    beforeSeq?: number;
    afterSeq?: number;
    topicId?: number;
    threadRootMessageId?: number;
    searchQuery?: string;
    limit?: number;
  }
) {
  const { chat } = await requireChatMembership(chatId, userId);
  try {
    const limit = Math.min(Math.max(options.limit || 60, 1), 100);
    const conditions = [
      eq(messages.chatId, chatId),
      or(isNull(messages.expiresAt), gt(messages.expiresAt, new Date())),
    ];

    if (typeof options.threadRootMessageId === 'number') {
      conditions.push(eq(messages.threadRootMessageId, options.threadRootMessageId));
    } else {
      conditions.push(isNull(messages.threadRootMessageId));
    }

    if (typeof options.beforeSeq === 'number') {
      conditions.push(lt(messages.seq, options.beforeSeq));
    }
    if (typeof options.afterSeq === 'number') {
      conditions.push(gt(messages.seq, options.afterSeq));
    }
    if (typeof options.topicId === 'number') {
      conditions.push(eq(messages.topicId, options.topicId));
    }
    if (options.searchQuery && options.searchQuery.trim()) {
      conditions.push(ilike(messages.content, `%${options.searchQuery.trim()}%`));
    }

    const rows = await db
      .select({
        message: messages,
        sender: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
        bot: {
          id: bots.id,
          username: bots.username,
          displayName: bots.displayName,
        },
        media: mediaFiles,
      })
      .from(messages)
      .leftJoin(users, eq(messages.senderId, users.id))
      .leftJoin(bots, eq(messages.viaBotId, bots.id))
      .leftJoin(mediaFiles, eq(messages.mediaFileId, mediaFiles.id))
      .where(and(...conditions))
      .orderBy(
        typeof options.afterSeq === 'number' || typeof options.threadRootMessageId === 'number'
          ? messages.seq
          : desc(messages.seq)
      )
      .limit(limit);

    const formatted = rows.map((r) =>
      formatMessageRow(r.message, r.sender, r.bot, r.media, userId)
    );

    if (
      typeof options.afterSeq !== 'number' &&
      typeof options.threadRootMessageId !== 'number'
    ) {
      formatted.reverse();
    }

    return {
      messages: formatted,
      hasMore: rows.length === limit,
      latestSeq: chat.lastMessageSeq,
    };
  } catch (error) {
    console.error('Failed to query messages:', error);
    throw new Error('Failed to load messages.', { cause: error });
  }
}

export async function createChatMessage(
  chatId: number,
  userId: number,
  params: {
    content: string;
    clientMutationId?: string;
    topicId?: number | null;
    replyToMessageId?: number | null;
    threadRootMessageId?: number | null;
    mediaFileId?: string | null;
    isSilent?: boolean;
    messageType?: string;
    viaBotId?: number | null;
    inlineKeyboard?: InlineButton[][] | null;
  }
) {
  const { chat, member } = await requireChatMembership(chatId, userId);

  const isCommentReply = typeof params.threadRootMessageId === 'number';
  if (!member.canPost && !isCommentReply && !params.viaBotId) {
    throw new ForbiddenError('Only channel admins can broadcast messages here.');
  }

  const trimmed = params.content.trim();
  if (!trimmed && !params.mediaFileId) {
    throw new BadRequestError('Message content or attachment is required.');
  }

  if (chat.slowModeSeconds > 0 && member.role === 'member' && !params.viaBotId) {
    const recent = await db
      .select({ createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.chatId, chatId), eq(messages.senderId, userId)))
      .orderBy(desc(messages.createdAt))
      .limit(1);

    if (recent.length > 0) {
      const elapsedSec = (Date.now() - recent[0].createdAt.getTime()) / 1000;
      if (elapsedSec < chat.slowModeSeconds) {
        const waitSec = Math.ceil(chat.slowModeSeconds - elapsedSec);
        throw new BadRequestError(`Slow mode active: please wait ${waitSec}s before posting.`);
      }
    }
  }

  try {
    return await db.transaction(async (tx) => {
      if (params.clientMutationId) {
        const dup = await tx
          .select({
            message: messages,
            sender: {
              id: users.id,
              username: users.username,
              displayName: users.displayName,
              avatarUrl: users.avatarUrl,
            },
            bot: {
              id: bots.id,
              username: bots.username,
              displayName: bots.displayName,
            },
            media: mediaFiles,
          })
          .from(messages)
          .leftJoin(users, eq(messages.senderId, users.id))
          .leftJoin(bots, eq(messages.viaBotId, bots.id))
          .leftJoin(mediaFiles, eq(messages.mediaFileId, mediaFiles.id))
          .where(
            and(
              eq(messages.chatId, chatId),
              eq(messages.clientMutationId, params.clientMutationId)
            )
          )
          .limit(1);

        if (dup.length > 0) {
          return {
            message: formatMessageRow(
              dup[0].message,
              dup[0].sender,
              dup[0].bot,
              dup[0].media,
              userId
            ),
            deduplicated: true,
          };
        }
      }

      if (params.mediaFileId) {
        const mediaRows = await tx
          .select()
          .from(mediaFiles)
          .where(and(eq(mediaFiles.id, params.mediaFileId), eq(mediaFiles.chatId, chatId)))
          .limit(1);
        if (mediaRows.length === 0 || mediaRows[0].status !== 'completed') {
          throw new BadRequestError('Attached media upload is incomplete or invalid.');
        }
      }

      if (isCommentReply) {
        await tx
          .update(messages)
          .set({ commentCount: sql`${messages.commentCount} + 1` })
          .where(
            and(
              eq(messages.id, params.threadRootMessageId!),
              eq(messages.chatId, chatId)
            )
          );
      }

      const [updatedChat] = await tx
        .update(chats)
        .set({
          lastMessageSeq: sql`${chats.lastMessageSeq} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(chats.id, chatId))
        .returning({ lastMessageSeq: chats.lastMessageSeq });

      const seq = updatedChat.lastMessageSeq;
      const expiresAt =
        chat.type === 'secret' && chat.selfDestructSeconds > 0
          ? new Date(Date.now() + chat.selfDestructSeconds * 1000)
          : null;

      const [senderRow] = await tx
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      const authorSignature =
        chat.type === 'channel' && chat.signAdminMessages && !isCommentReply && senderRow
          ? senderRow.displayName
          : null;

      const [inserted] = await tx
        .insert(messages)
        .values({
          chatId,
          topicId: params.topicId ?? null,
          senderId: params.viaBotId ? null : userId,
          viaBotId: params.viaBotId ?? null,
          mediaFileId: params.mediaFileId ?? null,
          seq,
          clientMutationId: params.clientMutationId ?? null,
          content: trimmed.slice(0, 4000) || 'Media attachment',
          messageType: params.messageType || 'text',
          replyToMessageId: params.replyToMessageId ?? null,
          threadRootMessageId: params.threadRootMessageId ?? null,
          authorSignature,
          inlineKeyboard: params.inlineKeyboard ?? null,
          isSilent: Boolean(params.isSilent),
          expiresAt,
        })
        .returning();

      await tx
        .update(chatMembers)
        .set({
          lastReadSeq: sql`GREATEST(${chatMembers.lastReadSeq}, ${seq})`,
        })
        .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));

      let botRow: { id: number; username: string; displayName: string } | null = null;
      if (params.viaBotId) {
        const bRows = await tx
          .select({ id: bots.id, username: bots.username, displayName: bots.displayName })
          .from(bots)
          .where(eq(bots.id, params.viaBotId))
          .limit(1);
        botRow = bRows[0] || null;
      }

      let mediaRow: typeof mediaFiles.$inferSelect | null = null;
      if (params.mediaFileId) {
        const mRows = await tx
          .select()
          .from(mediaFiles)
          .where(eq(mediaFiles.id, params.mediaFileId))
          .limit(1);
        mediaRow = mRows[0] || null;
      }

      return {
        message: formatMessageRow(
          inserted,
          params.viaBotId ? null : senderRow || null,
          botRow,
          mediaRow,
          userId
        ),
        deduplicated: false,
      };
    });
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    console.error('Failed to insert message:', error);
    throw new Error('Failed to deliver message.', { cause: error });
  }
}

export async function incrementChannelMessageViews(
  chatId: number,
  userId: number,
  messageIds: number[]
) {
  const { chat } = await requireChatMembership(chatId, userId);
  if (chat.type !== 'channel' || messageIds.length === 0) return [];
  try {
    const cleanIds = messageIds.slice(0, 50).filter((id) => Number.isInteger(id) && id > 0);
    if (cleanIds.length === 0) return [];
    return await db
      .update(messages)
      .set({ viewsCount: sql`${messages.viewsCount} + 1` })
      .where(and(eq(messages.chatId, chatId), inArray(messages.id, cleanIds)))
      .returning({ id: messages.id, viewsCount: messages.viewsCount });
  } catch (error) {
    console.error('Failed to increment channel views:', error);
    return [];
  }
}

export async function editChatMessage(
  chatId: number,
  messageId: number,
  userId: number,
  content: string,
  expectedEditVersion?: number
) {
  await requireChatMembership(chatId, userId);
  const trimmed = content.trim();
  if (!trimmed) throw new BadRequestError('Message cannot be empty.');

  try {
    const existingRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.chatId, chatId)))
      .limit(1);

    if (existingRows.length === 0) throw new NotFoundError('Message not found.');
    const existing = existingRows[0];

    if (existing.senderId !== userId) {
      throw new ForbiddenError('You can only edit your own messages.');
    }
    if (existing.deletedForEveryone) {
      throw new BadRequestError('Deleted messages cannot be edited.');
    }
    if (typeof expectedEditVersion === 'number' && existing.editVersion !== expectedEditVersion) {
      throw new ConflictError('Message was modified on another device.', existing);
    }

    const [updated] = await db
      .update(messages)
      .set({
        content: trimmed.slice(0, 4000),
        isEdited: true,
        editVersion: existing.editVersion + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(messages.id, messageId), eq(messages.editVersion, existing.editVersion)))
      .returning();

    if (!updated) {
      const latest = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
      throw new ConflictError('Concurrent edit conflict detected.', latest[0]);
    }

    return updated;
  } catch (error) {
    if (
      error instanceof ForbiddenError ||
      error instanceof NotFoundError ||
      error instanceof BadRequestError ||
      error instanceof ConflictError
    ) {
      throw error;
    }
    console.error('Failed to edit message:', error);
    throw new Error('Failed to edit message.', { cause: error });
  }
}

export async function deleteChatMessage(chatId: number, messageId: number, userId: number) {
  const { member } = await requireChatMembership(chatId, userId);
  try {
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.chatId, chatId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundError('Message not found.');

    const msg = rows[0];
    if (msg.senderId !== userId && !member.canDeleteOthers) {
      throw new ForbiddenError('You do not have permission to delete this message.');
    }

    const [updated] = await db
      .update(messages)
      .set({
        deletedForEveryone: true,
        content: 'This message was deleted',
        editVersion: msg.editVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, messageId))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) throw error;
    console.error('Failed to delete message:', error);
    throw new Error('Failed to delete message.', { cause: error });
  }
}

export async function toggleMessageReaction(
  chatId: number,
  messageId: number,
  userId: number,
  emoji: string
) {
  await requireChatMembership(chatId, userId);
  const cleanEmoji = emoji.trim().slice(0, 12);
  if (!cleanEmoji) throw new BadRequestError('Reaction emoji required.');

  try {
    return await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(messages)
        .where(and(eq(messages.id, messageId), eq(messages.chatId, chatId)))
        .limit(1);

      if (rows.length === 0) throw new NotFoundError('Message not found.');
      const msg = rows[0];
      const nextReactions: Record<string, number[]> = { ...(msg.reactions || {}) };
      const currentUsers = new Set(nextReactions[cleanEmoji] || []);

      if (currentUsers.has(userId)) {
        currentUsers.delete(userId);
      } else {
        currentUsers.add(userId);
      }

      if (currentUsers.size === 0) {
        delete nextReactions[cleanEmoji];
      } else {
        nextReactions[cleanEmoji] = Array.from(currentUsers);
      }

      const [updated] = await tx
        .update(messages)
        .set({
          reactions: nextReactions,
          updatedAt: new Date(),
        })
        .where(eq(messages.id, messageId))
        .returning();

      return updated;
    });
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    console.error('Failed to toggle reaction:', error);
    throw new Error('Failed to update reaction.', { cause: error });
  }
}

export async function markChatAsRead(chatId: number, userId: number, seq: number) {
  await requireChatMembership(chatId, userId);
  try {
    const [updated] = await db
      .update(chatMembers)
      .set({
        lastReadSeq: sql`GREATEST(${chatMembers.lastReadSeq}, ${seq})`,
      })
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)))
      .returning({
        lastReadSeq: chatMembers.lastReadSeq,
      });
    return updated;
  } catch (error) {
    console.error('Failed to advance read pointer:', error);
    throw new Error('Failed to update read status.', { cause: error });
  }
}

export async function pinChatMessage(chatId: number, userId: number, messageId: number | null) {
  const { chat, member } = await requireChatMembership(chatId, userId);
  if (!member.canPin && chat.type !== 'direct' && chat.type !== 'saved') {
    throw new ForbiddenError('You do not have permission to pin messages here.');
  }
  try {
    const [updated] = await db
      .update(chats)
      .set({ pinnedMessageId: messageId, updatedAt: new Date() })
      .where(eq(chats.id, chatId))
      .returning();
    return updated;
  } catch (error) {
    console.error('Failed to pin message:', error);
    throw new Error('Failed to pin message.', { cause: error });
  }
}

export async function listActiveStories() {
  try {
    const now = new Date();
    return await db
      .select({
        story: stories,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(stories)
      .innerJoin(users, eq(stories.userId, users.id))
      .where(gt(stories.expiresAt, now))
      .orderBy(desc(stories.createdAt))
      .limit(40);
  } catch (error) {
    console.error('Failed to load stories:', error);
    throw new Error('Failed to load stories.', { cause: error });
  }
}

export async function createStory(
  userId: number,
  params: { caption: string; bgGradient?: string; privacy?: string }
) {
  const caption = params.caption.trim().slice(0, 280);
  if (!caption) throw new BadRequestError('Story caption is required.');

  const privacy = ['everyone', 'contacts', 'close_friends'].includes(params.privacy || '')
    ? (params.privacy as string)
    : 'everyone';

  try {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const [created] = await db
      .insert(stories)
      .values({
        userId,
        caption,
        bgGradient: params.bgGradient || 'from-sky-600 to-indigo-700',
        privacy,
        expiresAt,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Failed to create story:', error);
    throw new Error('Failed to publish story.', { cause: error });
  }
}

export async function incrementStoryViews(storyId: number) {
  try {
    const [updated] = await db
      .update(stories)
      .set({ viewsCount: sql`${stories.viewsCount} + 1` })
      .where(eq(stories.id, storyId))
      .returning();
    return updated;
  } catch (error) {
    console.error('Failed to increment story views:', error);
    return null;
  }
}

// --- Chunked File Uploads & Voice Notes ---
export async function initChunkedMediaUpload(
  chatId: number,
  userId: number,
  params: {
    fileName: string;
    mimeType: string;
    totalSize: number;
    chunkCount: number;
    durationSeconds?: number;
    waveform?: number[];
  }
) {
  const { member } = await requireChatMembership(chatId, userId);
  if (!member.canPost) {
    throw new ForbiddenError('You do not have permission to upload media in this chat.');
  }
  if (params.totalSize <= 0 || params.totalSize > 15 * 1024 * 1024) {
    throw new BadRequestError('File size must be between 1 byte and 15 MB.');
  }
  if (params.chunkCount <= 0 || params.chunkCount > 64) {
    throw new BadRequestError('Invalid chunk count.');
  }

  try {
    const [file] = await db
      .insert(mediaFiles)
      .values({
        uploaderId: userId,
        chatId,
        fileName: params.fileName.trim().slice(0, 120) || 'attachment',
        mimeType: params.mimeType.trim().slice(0, 100) || 'application/octet-stream',
        totalSize: params.totalSize,
        chunkCount: params.chunkCount,
        durationSeconds: Math.max(0, Math.round(params.durationSeconds || 0)),
        waveform: Array.isArray(params.waveform) ? params.waveform.slice(0, 48) : [],
      })
      .returning();

    return file;
  } catch (error) {
    console.error('Failed to init media upload:', error);
    throw new Error('Failed to initialize chunked upload.', { cause: error });
  }
}

export async function storeMediaChunk(
  fileId: string,
  userId: number,
  chunkIndex: number,
  dataBase64: string
) {
  try {
    const rows = await db
      .select()
      .from(mediaFiles)
      .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.uploaderId, userId)))
      .limit(1);

    if (rows.length === 0) throw new NotFoundError('Upload session not found.');
    const file = rows[0];
    if (chunkIndex < 0 || chunkIndex >= file.chunkCount) {
      throw new BadRequestError('Chunk index out of range.');
    }
    if (!dataBase64 || dataBase64.length > 1024 * 1024) {
      throw new BadRequestError('Invalid chunk payload size.');
    }

    await db
      .insert(mediaChunks)
      .values({
        fileId,
        chunkIndex,
        dataBase64,
      })
      .onConflictDoUpdate({
        target: [mediaChunks.fileId, mediaChunks.chunkIndex],
        set: { dataBase64 },
      });

    const [updated] = await db
      .update(mediaFiles)
      .set({ uploadedChunks: sql`LEAST(${mediaFiles.chunkCount}, ${mediaFiles.uploadedChunks} + 1)` })
      .where(eq(mediaFiles.id, fileId))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof BadRequestError) throw error;
    console.error('Failed to store chunk:', error);
    throw new Error('Failed to upload media chunk.', { cause: error });
  }
}

export async function completeMediaUpload(fileId: string, userId: number) {
  try {
    const rows = await db
      .select()
      .from(mediaFiles)
      .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.uploaderId, userId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundError('Upload session not found.');

    const chunks = await db
      .select({ chunkIndex: mediaChunks.chunkIndex })
      .from(mediaChunks)
      .where(eq(mediaChunks.fileId, fileId));

    if (chunks.length < rows[0].chunkCount) {
      throw new BadRequestError('Missing chunks: upload is incomplete.');
    }

    const [completed] = await db
      .update(mediaFiles)
      .set({ status: 'completed', uploadedChunks: rows[0].chunkCount })
      .where(eq(mediaFiles.id, fileId))
      .returning();

    return {
      ...completed,
      url: signMediaAccessUrl(completed.id, userId),
    };
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof BadRequestError) throw error;
    console.error('Failed to complete upload:', error);
    throw new Error('Failed to finalize upload.', { cause: error });
  }
}

export async function assembleMediaBuffer(fileId: string) {
  try {
    const fileRows = await db
      .select()
      .from(mediaFiles)
      .where(and(eq(mediaFiles.id, fileId), eq(mediaFiles.status, 'completed')))
      .limit(1);
    if (fileRows.length === 0) return null;

    const chunkRows = await db
      .select()
      .from(mediaChunks)
      .where(eq(mediaChunks.fileId, fileId))
      .orderBy(mediaChunks.chunkIndex);

    const buffers = chunkRows.map((c) => Buffer.from(c.dataBase64, 'base64'));
    return {
      file: fileRows[0],
      buffer: Buffer.concat(buffers),
    };
  } catch (error) {
    console.error('Failed to assemble media buffer:', error);
    return null;
  }
}

// --- Bot API Framework ---
export async function listBotsDirectory(ownerId: number) {
  try {
    const rows = await db
      .select({
        id: bots.id,
        ownerId: bots.ownerId,
        username: bots.username,
        displayName: bots.displayName,
        description: bots.description,
        tokenPrefix: bots.tokenPrefix,
        webhookUrl: bots.webhookUrl,
        commands: bots.commands,
        isActive: bots.isActive,
        createdAt: bots.createdAt,
      })
      .from(bots)
      .where(or(eq(bots.ownerId, ownerId), eq(bots.isActive, true)))
      .orderBy(desc(bots.createdAt));

    return rows.map((b) => ({
      ...b,
      isMine: b.ownerId === ownerId,
    }));
  } catch (error) {
    console.error('Failed to list bots:', error);
    throw new Error('Failed to load bots.', { cause: error });
  }
}

export async function createBotAccount(
  ownerId: number,
  params: {
    username: string;
    displayName: string;
    description?: string;
    webhookUrl?: string;
    commands?: BotCommandItem[];
  }
) {
  const cleanHandle = params.username
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '');

  if (cleanHandle.length < 4 || !cleanHandle.endsWith('bot')) {
    throw new BadRequestError('Bot @username must be at least 4 characters and end with "bot".');
  }
  const cleanDisplay = params.displayName.trim().slice(0, 64);
  if (!cleanDisplay) throw new BadRequestError('Bot display name is required.');

  let safeWebhook: string | null = null;
  if (params.webhookUrl && params.webhookUrl.trim()) {
    try {
      safeWebhook = validateSafeWebhookUrl(params.webhookUrl);
    } catch (err) {
      throw new BadRequestError(err instanceof Error ? err.message : 'Invalid webhook URL.');
    }
  }

  const existing = await db
    .select({ id: bots.id })
    .from(bots)
    .where(eq(bots.username, cleanHandle))
    .limit(1);
  if (existing.length > 0) throw new ConflictError('That bot @username is already registered.');

  const rawToken = `${cleanHandle.slice(0, 6)}_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const tokenPrefix = `${rawToken.slice(0, 12)}...`;

  const defaultCommands: BotCommandItem[] =
    Array.isArray(params.commands) && params.commands.length > 0
      ? params.commands
      : [
          { command: '/start', description: 'Initialize bot session' },
          { command: '/help', description: 'Show available commands' },
          { command: '/status', description: 'Check bot webhook status' },
        ];

  try {
    const [created] = await db
      .insert(bots)
      .values({
        ownerId,
        username: cleanHandle,
        displayName: cleanDisplay,
        description: (params.description || '').trim().slice(0, 240),
        tokenHash,
        tokenPrefix,
        webhookUrl: safeWebhook,
        commands: defaultCommands,
      })
      .returning({
        id: bots.id,
        ownerId: bots.ownerId,
        username: bots.username,
        displayName: bots.displayName,
        description: bots.description,
        tokenPrefix: bots.tokenPrefix,
        webhookUrl: bots.webhookUrl,
        commands: bots.commands,
        isActive: bots.isActive,
        createdAt: bots.createdAt,
      });

    return { bot: created, apiToken: rawToken };
  } catch (error) {
    console.error('Failed to create bot:', error);
    throw new Error('Failed to register bot.', { cause: error });
  }
}

export async function deleteBotAccount(botId: number, ownerId: number) {
  try {
    const deleted = await db
      .delete(bots)
      .where(and(eq(bots.id, botId), eq(bots.ownerId, ownerId)))
      .returning({ id: bots.id });
    if (deleted.length === 0) throw new NotFoundError('Bot not found.');
    return deleted[0];
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    console.error('Failed to delete bot:', error);
    throw new Error('Failed to delete bot.', { cause: error });
  }
}

export async function openBotConversation(userId: number, botId: number) {
  try {
    const botRows = await db.select().from(bots).where(eq(bots.id, botId)).limit(1);
    if (botRows.length === 0) throw new NotFoundError('Bot not found.');
    const bot = botRows[0];

    const existing = await db
      .select({ chat: chats })
      .from(chatMembers)
      .innerJoin(chats, eq(chatMembers.chatId, chats.id))
      .where(
        and(
          eq(chatMembers.userId, userId),
          eq(chats.type, 'bot'),
          eq(chats.username, `chat_${bot.username}_u${userId}`)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return { chatId: existing[0].chat.id, created: false };
    }

    return await db.transaction(async (tx) => {
      const [createdChat] = await tx
        .insert(chats)
        .values({
          type: 'bot',
          title: bot.displayName,
          username: `chat_${bot.username}_u${userId}`,
          description: bot.description || `Bot @${bot.username}`,
          ownerId: userId,
          lastMessageSeq: 1,
        })
        .returning();

      await tx.insert(chatMembers).values({
        chatId: createdChat.id,
        userId,
        role: 'owner',
        canPost: true,
        canPin: true,
        canDeleteOthers: true,
        lastReadSeq: 0,
      });

      const cmdList = bot.commands.map((c) => `${c.command} — ${c.description}`).join('\n');
      const buttons: InlineButton[][] = [
        bot.commands.slice(0, 3).map((c) => ({
          text: c.command,
          callbackData: `cmd:${bot.id}:${c.command}`,
        })),
      ];

      await tx.insert(messages).values({
        chatId: createdChat.id,
        viaBotId: bot.id,
        seq: 1,
        clientMutationId: `bot-welcome-${createdChat.id}`,
        content: `${bot.displayName} (@${bot.username}) is ready.\n\nAvailable commands:\n${cmdList}`,
        messageType: 'bot',
        inlineKeyboard: buttons,
      });

      return { chatId: createdChat.id, created: true };
    });
  } catch (error) {
    if (error instanceof NotFoundError) throw error;
    console.error('Failed to open bot conversation:', error);
    throw new Error('Failed to start bot chat.', { cause: error });
  }
}

export async function dispatchBotInteraction(params: {
  chatId: number;
  userId: number;
  botId?: number;
  commandText?: string;
  callbackData?: string;
}) {
  const { chat } = await requireChatMembership(params.chatId, params.userId);

  let targetBot: typeof bots.$inferSelect | null = null;
  if (params.botId) {
    const rows = await db.select().from(bots).where(eq(bots.id, params.botId)).limit(1);
    targetBot = rows[0] || null;
  } else if (chat.type === 'bot' && chat.username) {
    const handleMatch = chat.username.match(/^chat_(.+)_u\d+$/);
    if (handleMatch) {
      const rows = await db
        .select()
        .from(bots)
        .where(eq(bots.username, handleMatch[1]))
        .limit(1);
      targetBot = rows[0] || null;
    }
  }

  if (!targetBot) return null;

  let replyText = '';
  let inlineKeyboard: InlineButton[][] | null = null;

  const triggerText = params.callbackData?.startsWith(`cmd:${targetBot.id}:`)
    ? params.callbackData.split(':').slice(2).join(':')
    : params.commandText || '';

  // Forward to external webhook URL if configured (with strict timeout & SSRF guard)
  if (targetBot.webhookUrl) {
    try {
      const safeUrl = validateSafeWebhookUrl(targetBot.webhookUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const webhookRes = await fetch(safeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: params.chatId,
          userId: params.userId,
          command: params.commandText || null,
          callbackData: params.callbackData || null,
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (webhookRes.ok) {
        const json = (await webhookRes.json().catch(() => null)) as {
          text?: string;
          inlineKeyboard?: InlineButton[][];
        } | null;
        if (json?.text) {
          replyText = String(json.text).slice(0, 2000);
          if (Array.isArray(json.inlineKeyboard)) {
            inlineKeyboard = json.inlineKeyboard;
          }
        }
      }
    } catch {
      // Fall back cleanly to built-in command handler when webhook is unreachable
    }
  }

  if (!replyText) {
    const cmd = triggerText.trim().split(/\s+/)[0].toLowerCase();
    const matchedCmd = targetBot.commands.find((c) => c.command.toLowerCase() === cmd);

    if (matchedCmd?.replyTemplate) {
      replyText = matchedCmd.replyTemplate;
    } else if (cmd === '/start') {
      replyText = `Bot @${targetBot.username} initialized. Select a command below or type a /command.`;
      inlineKeyboard = [
        targetBot.commands.slice(0, 3).map((c) => ({
          text: c.command,
          callbackData: `cmd:${targetBot!.id}:${c.command}`,
        })),
      ];
    } else if (cmd === '/help') {
      replyText = `Commands for @${targetBot.username}:\n${targetBot.commands
        .map((c) => `${c.command} — ${c.description}`)
        .join('\n')}`;
    } else if (cmd === '/status') {
      replyText = `@${targetBot.username} is active · Webhook: ${
        targetBot.webhookUrl ? 'Configured' : 'Built-in command router'
      }`;
    } else if (params.callbackData) {
      replyText = `Callback received: ${params.callbackData}`;
    } else {
      replyText = `Received command "${cmd}" on @${targetBot.username}. Try /help to inspect commands.`;
    }
  }

  const created = await createChatMessage(params.chatId, params.userId, {
    content: replyText,
    messageType: 'bot',
    viaBotId: targetBot.id,
    inlineKeyboard,
  });

  return created.message;
}

export async function authenticateBotToken(rawToken: string) {
  const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  const rows = await db
    .select()
    .from(bots)
    .where(and(eq(bots.tokenHash, tokenHash), eq(bots.isActive, true)))
    .limit(1);
  return rows[0] || null;
}
