import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/context/AuthContext';

export default function AdminProtectedLayout() {
  const { user, loading } = useAuth();

  if (loading) return null;
  if (!user) return <Redirect href="/(auth)/login" />;
  if (user.role !== 'ADMIN' || user.status !== 'approved') {
    return <Redirect href="/(app)/session" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
