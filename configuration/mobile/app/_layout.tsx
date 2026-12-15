import '../global.css';
import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { AuthProvider, useAuth } from '../src/context/AuthContext';

function RouteGuard() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const inAuthGroup = segments[0] === '(auth)';
    const inAdminGroup = segments[0] === '(admin)';

    if (!user) {
      if (!inAuthGroup) router.replace('/(auth)/login');
      return;
    }

    if (user.status !== 'approved') {
      router.replace('/(auth)/pending');
      return;
    }

    // Protection stricte : aucun utilisateur non-ADMIN ne peut rester dans (admin)
    if (inAdminGroup && user.role !== 'ADMIN') {
      router.replace('/(app)/session');
      return;
    }

    // Redirection automatique après connexion sur le seul écran de login
    if (inAuthGroup) {
      router.replace(user.role === 'ADMIN' ? '/(admin)/accounts' : '/(app)/session');
    }
  }, [user, loading, segments]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(app)" />
      <Stack.Screen name="(admin)" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RouteGuard />
    </AuthProvider>
  );
}
