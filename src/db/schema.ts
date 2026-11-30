import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export interface InlineButton {
  text: string;
  callbackData: string;
  url?: string;
}

export interface BotCommandItem {
  command: string;
  description: string;
  replyTemplate?: string;
}

export interface PollOptionItem {
  id: string;
  text: string;
}

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    username: text('username').unique(),
    displayName: text('display_name').notNull(),
    bio: text('bio').default('').notNull(),
    avatarUrl: text('avatar_url'),
    twoFaEnabled: boolean('two_fa_enabled').default(false).notNull(),
    twoFaHint: text('two_fa_hint').default('').notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    isOnline: boolean('is_online').default(false).notNull(),
    preferredTheme: text('preferred_theme').default('light').notNull(),
    preferredWallpaper: text('preferred_wallpaper').default('alpine').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('users_username_idx').on(table.username),
    index('users_email_idx').on(table.email),
  ]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    deviceName: text('device_name').notNull(),
    platform: text('platform').default('web').notNull(),
    ipAddress: text('ip_address').default('0.0.0.0').notNull(),
    location: text('location').default('Cloud Session').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    tokenHash: text('token_hash').notNull(),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    revokedAt: timestamp('revoked_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('user_sessions_user_active_idx').on(table.userId, table.revokedAt),
  ]
);

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    destination: text('destination').notNull(),
    codeHash: text('code_hash').notNull(),
    purpose: text('purpose').default('device_verify').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    verifiedAt: timestamp('verified_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('otp_challenges_user_idx').on(table.userId, table.expiresAt)]
);

export const chatFolders = pgTable(
  'chat_folders',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    filterType: text('filter_type').default('all').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_folders_user_idx').on(table.userId, table.sortOrder)]
);

export const chats = pgTable(
  'chats',
  {
    id: serial('id').primaryKey(),
    type: text('type').notNull(), // 'saved' | 'direct' | 'secret' | 'supergroup' | 'channel' | 'bot'
    title: text('title').notNull(),
    username: text('username').unique(),
    description: text('description').default('').notNull(),
    avatarUrl: text('avatar_url'),
    ownerId: integer('owner_id').references(() => users.id, { onDelete: 'set null' }),
    slowModeSeconds: integer('slow_mode_seconds').default(0).notNull(),
    selfDestructSeconds: integer('self_destruct_seconds').default(0).notNull(),
    isForumEnabled: boolean('is_forum_enabled').default(false).notNull(),
    signAdminMessages: boolean('sign_admin_messages').default(true).notNull(),
    linkedDiscussionChatId: integer('linked_discussion_chat_id'),
    pinnedMessageId: integer('pinned_message_id'),
    lastMessageSeq: integer('last_message_seq').default(0).notNull(),
    antiSpamEnabled: boolean('anti_spam_enabled').default(false).notNull(),
    isPaid: boolean('is_paid').default(false).notNull(),
    subscriptionPriceCents: integer('subscription_price_cents').default(0).notNull(),
    currency: text('currency').default('USD').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('chats_type_updated_idx').on(table.type, table.updatedAt),
    index('chats_username_idx').on(table.username),
  ]
);

export const chatMembers = pgTable(
  'chat_members',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('member').notNull(), // 'owner' | 'admin' | 'member' | 'subscriber'
    canPost: boolean('can_post').default(true).notNull(),
    canPin: boolean('can_pin').default(false).notNull(),
    canDeleteOthers: boolean('can_delete_others').default(false).notNull(),
    lastReadSeq: integer('last_read_seq').default(0).notNull(),
    isMuted: boolean('is_muted').default(false).notNull(),
    isPinned: boolean('is_pinned').default(false).notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('chat_members_chat_user_uidx').on(table.chatId, table.userId),
    index('chat_members_user_chat_idx').on(table.userId, table.chatId),
  ]
);

export const forumTopics = pgTable(
  'forum_topics',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    iconColor: text('icon_color').default('#0EA5E9').notNull(),
    isClosed: boolean('is_closed').default(false).notNull(),
    createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('forum_topics_chat_idx').on(table.chatId)]
);

export const bots = pgTable(
  'bots',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull(),
    description: text('description').default('').notNull(),
    tokenHash: text('token_hash').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    webhookUrl: text('webhook_url'),
    commands: jsonb('commands').$type<BotCommandItem[]>().default([]).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('bots_owner_idx').on(table.ownerId)]
);

export const mediaFiles = pgTable(
  'media_files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uploaderId: integer('uploader_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    totalSize: integer('total_size').notNull(),
    chunkCount: integer('chunk_count').notNull(),
    uploadedChunks: integer('uploaded_chunks').default(0).notNull(),
    status: text('status').default('uploading').notNull(), // 'uploading' | 'completed'
    durationSeconds: integer('duration_seconds').default(0).notNull(),
    waveform: jsonb('waveform').$type<number[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('media_files_chat_idx').on(table.chatId)]
);

export const mediaChunks = pgTable(
  'media_chunks',
  {
    id: serial('id').primaryKey(),
    fileId: uuid('file_id')
      .references(() => mediaFiles.id, { onDelete: 'cascade' })
      .notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    dataBase64: text('data_base64').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('media_chunks_file_idx_uidx').on(table.fileId, table.chunkIndex)]
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    topicId: integer('topic_id').references(() => forumTopics.id, { onDelete: 'set null' }),
    senderId: integer('sender_id').references(() => users.id, { onDelete: 'set null' }),
    viaBotId: integer('via_bot_id').references(() => bots.id, { onDelete: 'set null' }),
    mediaFileId: uuid('media_file_id').references(() => mediaFiles.id, { onDelete: 'set null' }),
    seq: integer('seq').notNull(),
    clientMutationId: text('client_mutation_id'),
    content: text('content').notNull(),
    messageType: text('message_type').default('text').notNull(), // 'text' | 'voice' | 'file' | 'image' | 'system' | 'bot'
    replyToMessageId: integer('reply_to_message_id'),
    threadRootMessageId: integer('thread_root_message_id'),
    commentCount: integer('comment_count').default(0).notNull(),
    authorSignature: text('author_signature'),
    inlineKeyboard: jsonb('inline_keyboard').$type<InlineButton[][]>(),
    isSilent: boolean('is_silent').default(false).notNull(),
    isEdited: boolean('is_edited').default(false).notNull(),
    editVersion: integer('edit_version').default(1).notNull(),
    deletedForEveryone: boolean('deleted_for_everyone').default(false).notNull(),
    viewsCount: integer('views_count').default(1).notNull(),
    reactions: jsonb('reactions').$type<Record<string, number[]>>().default({}).notNull(),
    isExclusive: boolean('is_exclusive').default(false).notNull(),
    detectedLanguage: text('detected_language'),
    spamScore: integer('spam_score').default(0).notNull(),
    scheduledFor: timestamp('scheduled_for'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_chat_seq_idx').on(table.chatId, table.seq),
    index('messages_thread_root_idx').on(table.chatId, table.threadRootMessageId),
    uniqueIndex('messages_chat_client_mut_uidx').on(table.chatId, table.clientMutationId),
  ]
);

export const messageEditHistory = pgTable(
  'message_edit_history',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    previousContent: text('previous_content').notNull(),
    editVersion: integer('edit_version').notNull(),
    editedById: integer('edited_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('message_edit_history_msg_idx').on(table.messageId, table.editVersion)]
);

export const polls = pgTable(
  'polls',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    creatorId: integer('creator_id')
      .references(() => users.id, { onDelete: 'set null' }),
    question: text('question').notNull(),
    options: jsonb('options').$type<PollOptionItem[]>().default([]).notNull(),
    isQuiz: boolean('is_quiz').default(false).notNull(),
    correctOptionId: text('correct_option_id'),
    allowsMultiple: boolean('allows_multiple').default(false).notNull(),
    isAnonymous: boolean('is_anonymous').default(true).notNull(),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('polls_chat_idx').on(table.chatId),
    uniqueIndex('polls_message_uidx').on(table.messageId),
  ]
);

export const pollVotes = pgTable(
  'poll_votes',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    optionId: text('option_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('poll_votes_poll_user_opt_uidx').on(table.pollId, table.userId, table.optionId)]
);

export const channelSubscriptions = pgTable(
  'channel_subscriptions',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tierName: text('tier_name').default('Supporter').notNull(),
    priceCents: integer('price_cents').default(0).notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'canceled' | 'expired'
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('channel_subscriptions_chat_user_uidx').on(table.chatId, table.userId)]
);

export const liveRooms = pgTable(
  'live_rooms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    hostId: integer('host_id')
      .references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    roomType: text('room_type').default('audio').notNull(), // 'audio' | 'video'
    isActive: boolean('is_active').default(true).notNull(),
    participantCount: integer('participant_count').default(1).notNull(),
    raisedHands: jsonb('raised_hands').$type<number[]>().default([]).notNull(),
    activeSpeakers: jsonb('active_speakers').$type<number[]>().default([]).notNull(),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
  },
  (table) => [index('live_rooms_chat_active_idx').on(table.chatId, table.isActive)]
);

export const aiChatSummaries = pgTable(
  'ai_chat_summaries',
  {
    id: serial('id').primaryKey(),
    chatId: integer('chat_id')
      .references(() => chats.id, { onDelete: 'cascade' })
      .notNull(),
    requestedById: integer('requested_by_id').references(() => users.id, { onDelete: 'set null' }),
    fromSeq: integer('from_seq').notNull(),
    toSeq: integer('to_seq').notNull(),
    bullets: jsonb('bullets').$type<string[]>().default([]).notNull(),
    messageCount: integer('message_count').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_chat_summaries_chat_seq_idx').on(table.chatId, table.toSeq)]
);

export const aiTranslations = pgTable(
  'ai_translations',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    targetLang: text('target_lang').notNull(),
    translatedText: text('translated_text').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('ai_translations_msg_lang_uidx').on(table.messageId, table.targetLang)]
);

export const stories = pgTable(
  'stories',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    caption: text('caption').notNull(),
    bgGradient: text('bg_gradient').default('from-sky-600 to-indigo-700').notNull(),
    privacy: text('privacy').default('everyone').notNull(),
    linkUrl: text('link_url'),
    pollQuestion: text('poll_question'),
    pollOptions: jsonb('poll_options').$type<string[]>().default([]).notNull(),
    pollVotes: jsonb('poll_votes').$type<Record<string, number[]>>().default({}).notNull(),
    viewsCount: integer('views_count').default(0).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('stories_user_expires_idx').on(table.userId, table.expiresAt)]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(userSessions),
  folders: many(chatFolders),
  memberships: many(chatMembers),
  messages: many(messages),
  stories: many(stories),
  bots: many(bots),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const chatsRelations = relations(chats, ({ many, one }) => ({
  owner: one(users, {
    fields: [chats.ownerId],
    references: [users.id],
  }),
  members: many(chatMembers),
  topics: many(forumTopics),
  messages: many(messages),
}));

export const chatMembersRelations = relations(chatMembers, ({ one }) => ({
  chat: one(chats, {
    fields: [chatMembers.chatId],
    references: [chats.id],
  }),
  user: one(users, {
    fields: [chatMembers.userId],
    references: [users.id],
  }),
}));

export const forumTopicsRelations = relations(forumTopics, ({ one, many }) => ({
  chat: one(chats, {
    fields: [forumTopics.chatId],
    references: [chats.id],
  }),
  messages: many(messages),
}));

export const mediaFilesRelations = relations(mediaFiles, ({ many, one }) => ({
  chunks: many(mediaChunks),
  uploader: one(users, {
    fields: [mediaFiles.uploaderId],
    references: [users.id],
  }),
}));

export const mediaChunksRelations = relations(mediaChunks, ({ one }) => ({
  file: one(mediaFiles, {
    fields: [mediaChunks.fileId],
    references: [mediaFiles.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  chat: one(chats, {
    fields: [messages.chatId],
    references: [chats.id],
  }),
  topic: one(forumTopics, {
    fields: [messages.topicId],
    references: [forumTopics.id],
  }),
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
  }),
  bot: one(bots, {
    fields: [messages.viaBotId],
    references: [bots.id],
  }),
  media: one(mediaFiles, {
    fields: [messages.mediaFileId],
    references: [mediaFiles.id],
  }),
  editHistory: many(messageEditHistory),
  translations: many(aiTranslations),
}));

export const messageEditHistoryRelations = relations(messageEditHistory, ({ one }) => ({
  message: one(messages, {
    fields: [messageEditHistory.messageId],
    references: [messages.id],
  }),
}));

export const pollsRelations = relations(polls, ({ one, many }) => ({
  chat: one(chats, {
    fields: [polls.chatId],
    references: [chats.id],
  }),
  message: one(messages, {
    fields: [polls.messageId],
    references: [messages.id],
  }),
  votes: many(pollVotes),
}));

export const pollVotesRelations = relations(pollVotes, ({ one }) => ({
  poll: one(polls, {
    fields: [pollVotes.pollId],
    references: [polls.id],
  }),
  user: one(users, {
    fields: [pollVotes.userId],
    references: [users.id],
  }),
}));

export const channelSubscriptionsRelations = relations(channelSubscriptions, ({ one }) => ({
  chat: one(chats, {
    fields: [channelSubscriptions.chatId],
    references: [chats.id],
  }),
  user: one(users, {
    fields: [channelSubscriptions.userId],
    references: [users.id],
  }),
}));

export const liveRoomsRelations = relations(liveRooms, ({ one }) => ({
  chat: one(chats, {
    fields: [liveRooms.chatId],
    references: [chats.id],
  }),
}));

export const aiChatSummariesRelations = relations(aiChatSummaries, ({ one }) => ({
  chat: one(chats, {
    fields: [aiChatSummaries.chatId],
    references: [chats.id],
  }),
}));

export const aiTranslationsRelations = relations(aiTranslations, ({ one }) => ({
  message: one(messages, {
    fields: [aiTranslations.messageId],
    references: [messages.id],
  }),
}));

export const storiesRelations = relations(stories, ({ one }) => ({
  user: one(users, {
    fields: [stories.userId],
    references: [users.id],
  }),
}));
