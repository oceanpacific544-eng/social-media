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

export interface MediaAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  totalSize: number;
  durationSeconds: number;
  waveform: number[];
  url: string;
}

export interface BotAccount {
  id: number;
  ownerId: number;
  username: string;
  displayName: string;
  description: string;
  tokenPrefix: string;
  webhookUrl: string | null;
  commands: BotCommandItem[];
  isActive: boolean;
  isMine: boolean;
  createdAt: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  username: string | null;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  twoFaEnabled: boolean;
  twoFaHint: string;
  lastSeenAt: string;
  isOnline: boolean;
  preferredTheme: 'light' | 'dark';
  preferredWallpaper: 'alpine' | 'botanical' | 'neutral';
  createdAt: string;
}

export interface DeviceSession {
  id: string;
  deviceName: string;
  platform: string;
  ipAddress: string;
  location: string;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface ChatFolder {
  id: number;
  userId: number;
  name: string;
  filterType: string;
  sortOrder: number;
}

export interface PeerUserSummary {
  id: number;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string;
}

export interface ChatMembershipInfo {
  role: string;
  canPost: boolean;
  canPin: boolean;
  canDeleteOthers: boolean;
  lastReadSeq: number;
  isMuted: boolean;
  isPinned: boolean;
}

export interface ChatSummary {
  id: number;
  type: 'saved' | 'direct' | 'secret' | 'supergroup' | 'channel' | 'bot';
  title: string;
  username: string | null;
  description: string;
  avatarUrl: string | null;
  ownerId: number | null;
  slowModeSeconds: number;
  selfDestructSeconds: number;
  isForumEnabled: boolean;
  signAdminMessages: boolean;
  pinnedMessageId: number | null;
  lastMessageSeq: number;
  updatedAt: string;
  peerUser: PeerUserSummary | null;
  memberCount: number;
  membership: ChatMembershipInfo;
  maxPeerReadSeq: number;
  unreadCount: number;
  lastMessage: {
    id: number;
    seq: number;
    senderId: number | null;
    content: string;
    messageType: string;
    deletedForEveryone: boolean;
    createdAt: string;
  } | null;
}

export interface ForumTopic {
  id: number;
  chatId: number;
  title: string;
  iconColor: string;
  isClosed: boolean;
  createdAt: string;
}

export interface ChatMessage {
  id: number;
  chatId: number;
  topicId: number | null;
  senderId: number | null;
  viaBotId: number | null;
  mediaFileId: string | null;
  seq: number;
  clientMutationId: string | null;
  content: string;
  messageType: string;
  replyToMessageId: number | null;
  threadRootMessageId: number | null;
  commentCount: number;
  authorSignature: string | null;
  inlineKeyboard: InlineButton[][] | null;
  isSilent: boolean;
  isEdited: boolean;
  editVersion: number;
  deletedForEveryone: boolean;
  viewsCount: number;
  reactions: Record<string, number[]>;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  sender: {
    id: number;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
  } | null;
  bot: {
    id: number;
    username: string;
    displayName: string;
  } | null;
  media: MediaAttachment | null;
  pendingOffline?: boolean;
}

export interface ChatMemberItem {
  id: number;
  userId: number;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string;
  role: string;
  canPost: boolean;
  canPin: boolean;
  canDeleteOthers: boolean;
  lastReadSeq: number;
  joinedAt: string;
}

export interface StoryItem {
  story: {
    id: number;
    userId: number;
    caption: string;
    bgGradient: string;
    privacy: string;
    viewsCount: number;
    expiresAt: string;
    createdAt: string;
  };
  author: {
    id: number;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
  };
}

export interface PublicRoomItem {
  id: number;
  type: 'supergroup' | 'channel';
  title: string;
  username: string | null;
  description: string;
  isForumEnabled: boolean;
  isJoined: boolean;
}
