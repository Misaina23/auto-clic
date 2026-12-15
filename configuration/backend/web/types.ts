export type UserRole = 'ADMIN' | 'USER';

export type AccountStatus =
  | 'pending_verification'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface UserProfile {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  deviceLabel: string;
}

export interface AutomationConfig {
  packageName: string;
  likesLimit: number;
  shortsBeforeRefresh: number;
  skipToVideosIfFirstLiked: boolean;
  alreadyLikedVideosBeforeReopen: number;
  heartX: number;
  heartY: number;
  accessibilityEnabled: boolean;
}

export interface MediaItem {
  id: string;
  title: string;
  creatorHandle: string;
  kind: 'short' | 'video';
  storageProvider: 'cloudinary' | 's3' | 'stream';
  mediaUrl: string;
  thumbnailUrl: string;
  likesCount: number;
  commentsCount: number;
  isLikedByMe: boolean;
  durationSec: number;
  accentHue: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: 'approval' | 'session' | 'system';
  read: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetEmail?: string;
  createdAt: string;
}

export type AppRoute =
  | 'login'
  | 'register'
  | 'pending'
  | 'session'
  | 'media'
  | 'notifications'
  | 'admin'
  | 'blueprint';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: UserProfile;
  redirectTo: AppRoute;
}
