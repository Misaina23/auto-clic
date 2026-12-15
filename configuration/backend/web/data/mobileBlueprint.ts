export interface BlueprintFile {
  path: string;
  category: 'mobile' | 'backend';
  language: string;
  summary: string;
  content: string;
}

export const MOBILE_BLUEPRINT_FILES: BlueprintFile[] = [
  {
    path: 'configuration/mobile/eas.json',
    category: 'mobile',
    language: 'json',
    summary: 'Configuration EAS Build pour générer directement un fichier Android .apk installable',
    content: `{
  "cli": { "version": ">= 14.0.0" },
  "build": {
    "preview": {
      "distribution": "internal",
      "android": { "buildType": "apk" }
    },
    "production": {
      "android": { "buildType": "apk" }
    }
  }
}`,
  },
  {
    path: 'configuration/mobile/app.json',
    category: 'mobile',
    language: 'json',
    summary: 'Manifeste Android Expo MISAINA Auto Like (com.misaina.autolike, overlay et notifications)',
    content: `{
  "expo": {
    "name": "MISAINA Auto Like",
    "slug": "misaina-auto-like",
    "scheme": "misaina-autolike",
    "android": {
      "package": "com.misaina.autolike",
      "permissions": [
        "android.permission.INTERNET",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
        "android.permission.POST_NOTIFICATIONS"
      ]
    }
  }
}`,
  },
  {
    path: 'configuration/mobile/app/_layout.tsx',
    category: 'mobile',
    language: 'tsx',
    summary: 'Redirection automatique Admin / Utilisateur après connexion via le seul écran Login',
    content: `if (inAdminGroup && user.role !== 'ADMIN') {
  router.replace('/(app)/session');
  return;
}
if (inAuthGroup) {
  router.replace(user.role === 'ADMIN' ? '/(admin)/accounts' : '/(app)/session');
}`,
  },
  {
    path: 'configuration/mobile/app/(auth)/login.tsx',
    category: 'mobile',
    language: 'tsx',
    summary: 'Écran unique Connexion (NativeWind) orientant automatiquement ADMIN vers son espace',
    content: `// Un seul formulaire de connexion :
// - Si role === 'ADMIN' -> redirection automatique /(admin)/accounts
// - Si role === 'USER' approuvé -> redirection /(app)/session
// - Si en attente -> redirection /(auth)/pending`,
  },
  {
    path: 'configuration/mobile/android/AfreeAccessibilityService.kt',
    category: 'mobile',
    language: 'kotlin',
    summary: 'Service d’accessibilité Android natif (AFREE, TikTok, Instagram, YouTube, Facebook)',
    content: `fun performTap(x: Float, y: Float, callback: (() -> Unit)? = null) {
  val path = Path().apply { moveTo(x, y) }
  val stroke = GestureDescription.StrokeDescription(path, 0L, 45L)
  dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), ... )
}`,
  },
  {
    path: 'configuration/backend/src/server.ts',
    category: 'backend',
    language: 'ts',
    summary: 'Serveur Node.js + Express + PostgreSQL/Supabase autonome dans configuration/backend',
    content: `// Backend Node.js autonome dans configuration/backend/
// Routes: POST /api/auth/login, POST /api/auth/register (USER uniquement),
// GET/PATCH /api/admin/users protégés par requireAuth + requireAdmin.`,
  },
  {
    path: 'configuration/backend/Dockerfile',
    category: 'backend',
    language: 'dockerfile',
    summary: 'Conteneurisation Docker autonome du dossier configuration/backend',
    content: `FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm install tsx --no-save
COPY src ./src
COPY supabase ./supabase
COPY start.sh ./start.sh
RUN chmod +x ./start.sh
EXPOSE 3000
CMD ["./start.sh"]`,
  },
  {
    path: 'configuration/backend/start.sh',
    category: 'backend',
    language: 'bash',
    summary: 'Script de démarrage du backend Node.js dans configuration/backend',
    content: `#!/usr/bin/env sh
set -eu
echo "[MISAINA Backend] Booting Express API on port \${PORT:-3000}..."
mkdir -p /app/.data
exec npx tsx src/server.ts`,
  },
  {
    path: 'configuration/backend/supabase/schema.sql',
    category: 'backend',
    language: 'sql',
    summary: 'Base PostgreSQL / Supabase bloquant l’auto-inscription ADMIN',
    content: `CREATE OR REPLACE FUNCTION public.enforce_non_admin_signup()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('afree.allow_admin_seed', true) IS DISTINCT FROM 'true' THEN
    IF NEW.role = 'ADMIN' THEN
      NEW.role := 'USER';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;`,
  },
];
