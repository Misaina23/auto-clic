-- AFREE Auto Like — PostgreSQL / Supabase Schema
-- Aucun formulaire public pour créer un compte ADMIN :
-- le rôle ADMIN est attribué uniquement via insertion SQL directe en base.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'user_role'
  ) THEN
    CREATE TYPE public.user_role AS ENUM ('ADMIN', 'USER');
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'account_status'
  ) THEN
    CREATE TYPE public.account_status AS ENUM (
      'pending_verification',
      'pending_approval',
      'approved',
      'rejected',
      'suspended'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'USER',
  status account_status NOT NULL DEFAULT 'pending_verification',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verification_token TEXT,
  expo_push_token TEXT,
  device_label TEXT NOT NULL DEFAULT 'Android Expo Client',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION public.enforce_non_admin_signup()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('afree.allow_admin_seed', true) IS DISTINCT FROM 'true' THEN
    IF NEW.role = 'ADMIN' THEN
      NEW.role := 'USER';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_non_admin_signup ON public.users;
CREATE TRIGGER trg_enforce_non_admin_signup
BEFORE INSERT ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.enforce_non_admin_signup();

CREATE TABLE IF NOT EXISTS public.automation_configs (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  package_name TEXT NOT NULL DEFAULT 'com.around.afree',
  likes_limit INTEGER NOT NULL DEFAULT 5000,
  shorts_before_refresh INTEGER NOT NULL DEFAULT 20,
  skip_to_videos_if_first_liked BOOLEAN NOT NULL DEFAULT TRUE,
  already_liked_videos_before_reopen INTEGER NOT NULL DEFAULT 100,
  heart_x INTEGER NOT NULL DEFAULT 676,
  heart_y INTEGER NOT NULL DEFAULT 984,
  accessibility_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  session_likes INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  creator_handle TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('short', 'video')),
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('cloudinary', 's3', 'stream')),
  media_url TEXT NOT NULL,
  thumbnail_url TEXT,
  duration_sec INTEGER NOT NULL DEFAULT 20,
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'system',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
