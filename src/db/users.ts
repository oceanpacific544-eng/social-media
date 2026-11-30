import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { chatFolders, chatMembers, chats, messages, users } from './schema.ts';

function deriveHandleBase(email: string, displayName: string): string {
  const raw = (email.split('@')[0] || displayName || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (raw || 'user').slice(0, 20);
}

export async function getOrCreateUser(params: {
  uid: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
}) {
  try {
    const cleanName = params.displayName?.trim() || params.email.split('@')[0] || 'TeleCloud User';

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, params.uid))
      .limit(1);

    let userRecord = existing[0];

    if (!userRecord) {
      const baseHandle = deriveHandleBase(params.email, cleanName);
      const suffix = Math.floor(1000 + Math.random() * 9000);
      const candidateHandle = `${baseHandle}_${suffix}`;

      const inserted = await db
        .insert(users)
        .values({
          uid: params.uid,
          email: params.email,
          displayName: cleanName,
          username: candidateHandle,
          avatarUrl: params.avatarUrl || null,
          isOnline: true,
          lastSeenAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: params.email,
            lastSeenAt: new Date(),
            isOnline: true,
          },
        })
        .returning();

      userRecord = inserted[0];

      // Initialize personal Saved Messages cloud chat and default folders on first account creation
      await initializeUserDefaults(userRecord.id);
    } else {
      const updated = await db
        .update(users)
        .set({
          email: params.email,
          lastSeenAt: new Date(),
          isOnline: true,
          ...(params.avatarUrl && !userRecord.avatarUrl ? { avatarUrl: params.avatarUrl } : {}),
        })
        .where(eq(users.id, userRecord.id))
        .returning();
      userRecord = updated[0];
    }

    return userRecord;
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Unable to synchronize user account.', { cause: error });
  }
}

async function initializeUserDefaults(userId: number) {
  await db.transaction(async (tx) => {
    const existingFolders = await tx
      .select({ id: chatFolders.id })
      .from(chatFolders)
      .where(eq(chatFolders.userId, userId))
      .limit(1);

    if (existingFolders.length === 0) {
      await tx.insert(chatFolders).values([
        { userId, name: 'All', filterType: 'all', sortOrder: 0 },
        { userId, name: 'Personal', filterType: 'direct', sortOrder: 1 },
        { userId, name: 'Groups', filterType: 'supergroup', sortOrder: 2 },
        { userId, name: 'Channels', filterType: 'channel', sortOrder: 3 },
        { userId, name: 'Saved', filterType: 'saved', sortOrder: 4 },
      ]);
    }

    const existingMemberships = await tx
      .select({ id: chatMembers.id })
      .from(chatMembers)
      .where(eq(chatMembers.userId, userId))
      .limit(1);

    if (existingMemberships.length === 0) {
      const [savedChat] = await tx
        .insert(chats)
        .values({
          type: 'saved',
          title: 'Saved Messages',
          description: 'Personal encrypted cloud storage synced across all your active devices.',
          ownerId: userId,
          lastMessageSeq: 1,
        })
        .returning();

      await tx.insert(chatMembers).values({
        chatId: savedChat.id,
        userId,
        role: 'owner',
        canPost: true,
        canPin: true,
        canDeleteOthers: true,
        lastReadSeq: 1,
        isPinned: true,
      });

      await tx.insert(messages).values({
        chatId: savedChat.id,
        senderId: userId,
        seq: 1,
        clientMutationId: `welcome-saved-${userId}`,
        content:
          'Welcome to Saved Messages. Forward notes, links, or messages here to keep them synchronized across every device.',
        messageType: 'text',
      });
    }
  });
}

export async function getUserById(userId: number) {
  try {
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to get user by id:', error);
    throw new Error('Failed to fetch user profile.', { cause: error });
  }
}
