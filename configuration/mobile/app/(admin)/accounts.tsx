import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { apiFetch, type UserProfile } from '../../src/services/api';

export default function AdminAccountsScreen() {
  const { user, applySession, signOut } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [showCredentials, setShowCredentials] = useState(false);
  const [newEmail, setNewEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [credError, setCredError] = useState<string | null>(null);
  const [credMessage, setCredMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadUsers() {
    const res = await apiFetch<{ users: UserProfile[] }>('/api/admin/users');
    setUsers(res.users);
  }

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      void loadUsers();
      setNewEmail(user.email);
    }
  }, [user?.role, user?.email]);

  async function setStatus(id: string, status: 'approved' | 'rejected') {
    await apiFetch(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadUsers();
  }

  async function updateAdminAccount() {
    setCredError(null);
    setCredMessage(null);
    if (newPassword && newPassword !== confirmPassword) {
      setCredError('Les nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
        message?: string;
      }>('/api/admin/account', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword,
          newEmail: newEmail.trim().toLowerCase(),
          newPassword,
        }),
      });
      await applySession(res.accessToken, res.refreshToken, res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setCredMessage(res.message || 'Identifiants mis à jour.');
    } catch (e) {
      setCredError(e instanceof Error ? e.message : 'Erreur lors de la mise à jour.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView className="flex-1 bg-[#F4F5F7]" contentContainerClassName="p-5 pb-12">
      <View className="rounded-3xl bg-[#17253D] p-5 mb-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-lg font-bold text-white">Espace Administrateur</Text>
            <Text className="text-xs text-slate-300 mt-0.5">{user?.email}</Text>
          </View>
          <Pressable onPress={signOut} className="px-3 py-2 rounded-xl bg-white/15">
            <Text className="text-xs font-semibold text-white">Déconnexion</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() => {
            setShowCredentials((v) => !v);
            setCredError(null);
            setCredMessage(null);
          }}
          className="mt-3 py-2 px-3 rounded-xl bg-white/10 self-start"
        >
          <Text className="text-xs font-semibold text-white">
            {showCredentials ? 'Fermer identifiants' : 'E-mail / Mot de passe'}
          </Text>
        </Pressable>
      </View>

      {showCredentials ? (
        <View className="rounded-3xl bg-white p-4 border border-slate-200 mb-4">
          <Text className="text-sm font-bold text-[#17253D] mb-3">Compte administrateur</Text>
          {credError ? <Text className="text-xs text-red-600 mb-2">{credError}</Text> : null}
          {credMessage ? <Text className="text-xs text-emerald-700 mb-2">{credMessage}</Text> : null}
          <TextInput
            value={newEmail}
            onChangeText={setNewEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="Adresse e-mail"
            className="h-11 rounded-xl bg-slate-100 px-3.5 text-sm text-[#17253D] mb-2.5"
          />
          <TextInput
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            placeholder="Mot de passe actuel"
            className="h-11 rounded-xl bg-slate-100 px-3.5 text-sm text-[#17253D] mb-2.5"
          />
          <TextInput
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="Nouveau mot de passe (optionnel)"
            className="h-11 rounded-xl bg-slate-100 px-3.5 text-sm text-[#17253D] mb-2.5"
          />
          <TextInput
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            placeholder="Confirmer le nouveau mot de passe"
            className="h-11 rounded-xl bg-slate-100 px-3.5 text-sm text-[#17253D] mb-3"
          />
          <Pressable
            onPress={() => void updateAdminAccount()}
            disabled={saving}
            className="h-11 rounded-xl bg-[#F25C2A] items-center justify-center"
          >
            <Text className="text-xs font-semibold text-white">
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {users
        .filter((u) => u.role !== 'ADMIN')
        .map((item) => (
          <View
            key={item.id}
            className="rounded-2xl bg-white p-4 border border-slate-200 mb-3 flex-row items-center justify-between"
          >
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-[#17253D]">{item.email}</Text>
              <Text className="text-xs text-slate-500 mt-0.5">{item.status}</Text>
            </View>
            {item.status !== 'approved' ? (
              <Pressable
                onPress={() => void setStatus(item.id, 'approved')}
                className="px-3.5 py-2 rounded-xl bg-emerald-600"
              >
                <Text className="text-xs font-semibold text-white">Approuver</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
    </ScrollView>
  );
}
