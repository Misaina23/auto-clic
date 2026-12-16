import { useEffect, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { apiFetch, type UserProfile } from '../../src/services/api';

export default function SingleLoginScreen() {
  const { signIn, applySession } = useAuth();
  const params = useLocalSearchParams<{
    notice?: string;
    emailSent?: string;
    verificationUrl?: string;
  }>();
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [bootstrapEnabled, setBootstrapEnabled] = useState(false);
  const [checkingBootstrap, setCheckingBootstrap] = useState(true);
  const [bootstrapStatusError, setBootstrapStatusError] = useState<string | null>(null);
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ needsAdminSetup: boolean; bootstrapEnabled: boolean }>(
      '/api/auth/bootstrap-status'
    )
      .then((status) => {
        if (!active) return;
        setNeedsAdminSetup(status.needsAdminSetup);
        setBootstrapEnabled(status.bootstrapEnabled);
        setBootstrapStatusError(null);
      })
      .catch((e) => {
        if (active) {
          setBootstrapStatusError(
            e instanceof Error ? e.message : 'Impossible de vérifier le premier démarrage.'
          );
        }
      })
      .finally(() => {
        if (active) setCheckingBootstrap(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit() {
    setError(null);
    setSubmitting(true);
    try {
      // Un seul formulaire de connexion : Admin est automatiquement redirigé vers son espace
      await signIn(email.trim().toLowerCase(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Identifiants invalides');
    } finally {
      setSubmitting(false);
    }
  }

  async function onBootstrapAdmin() {
    setBootstrapError(null);
    setBootstrapping(true);
    try {
      const session = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
      }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          bootstrapKey,
          email: bootstrapEmail.trim().toLowerCase(),
          password: bootstrapPassword,
        }),
      });
      setBootstrapKey('');
      setBootstrapPassword('');
      await applySession(session.accessToken, session.refreshToken, session.user);
    } catch (e) {
      setBootstrapError(e instanceof Error ? e.message : 'Initialisation administrateur impossible.');
    } finally {
      setBootstrapping(false);
    }
  }

  return (
    <View className="flex-1 bg-[#F4F5F7] justify-center px-6">
      <View className="bg-white rounded-3xl p-6 border border-slate-200">
        {needsAdminSetup && bootstrapEnabled ? (
          <View className="mb-6 rounded-2xl bg-[#17253D] p-4">
            <Text className="text-lg font-bold text-white text-center mb-2">
              Première configuration admin
            </Text>
            <Text className="text-xs text-slate-200 text-center mb-4">
              Cette étape n’est disponible qu’avant la création du premier administrateur.
            </Text>
            {bootstrapError ? (
              <Text className="mb-3 rounded-xl bg-red-100 p-3 text-xs text-red-700">
                {bootstrapError}
              </Text>
            ) : null}
            <TextInput
              value={bootstrapKey}
              onChangeText={setBootstrapKey}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Clé secrète de bootstrap"
              placeholderTextColor="#CBD5E1"
              className="h-12 rounded-xl bg-white/10 px-4 text-sm text-white mb-3"
            />
            <TextInput
              value={bootstrapEmail}
              onChangeText={setBootstrapEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Adresse e-mail admin"
              placeholderTextColor="#CBD5E1"
              className="h-12 rounded-xl bg-white/10 px-4 text-sm text-white mb-3"
            />
            <TextInput
              value={bootstrapPassword}
              onChangeText={setBootstrapPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Mot de passe (8 caractères minimum)"
              placeholderTextColor="#CBD5E1"
              className="h-12 rounded-xl bg-white/10 px-4 text-sm text-white mb-4"
            />
            <Pressable
              onPress={() => void onBootstrapAdmin()}
              disabled={
                bootstrapping ||
                bootstrapKey.length < 32 ||
                !bootstrapEmail.trim() ||
                bootstrapPassword.length < 8
              }
              className="h-12 rounded-xl bg-[#F25C2A] items-center justify-center disabled:opacity-50"
            >
              {bootstrapping ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-white font-semibold text-sm">Créer le super-admin</Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {needsAdminSetup && !bootstrapEnabled && !checkingBootstrap ? (
          <Text className="mb-5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
            Le bootstrap est désactivé sur le serveur. Configurez ADMIN_BOOTSTRAP_KEY pour
            initialiser le premier administrateur.
          </Text>
        ) : null}
        {bootstrapStatusError ? (
          <Text className="mb-5 rounded-xl bg-red-50 p-3 text-xs text-red-700">
            {bootstrapStatusError}
          </Text>
        ) : null}

        <Text className="text-2xl font-bold text-[#17253D] text-center mb-4">Connexion</Text>

        {params.notice ? (
          <View className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 p-3">
            <Text className="text-xs text-emerald-800">{params.notice}</Text>
            {params.emailSent !== '1' && params.verificationUrl ? (
              <Pressable
                onPress={() => void Linking.openURL(String(params.verificationUrl))}
                className="mt-2 py-2 rounded-lg bg-[#3B5998] items-center"
              >
                <Text className="text-white text-xs font-semibold">
                  Ouvrir le lien de vérification
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {error ? (
          <View className="mb-4 rounded-xl bg-red-50 border border-red-200 p-3">
            <Text className="text-xs text-red-700">{error}</Text>
          </View>
        ) : null}

        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="Adresse e-mail"
          className="h-12 rounded-xl bg-slate-100 px-4 text-sm text-[#17253D] mb-3"
        />

        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="Mot de passe"
          className="h-12 rounded-xl bg-slate-100 px-4 text-sm text-[#17253D] mb-5"
        />

        <Pressable
          onPress={onSubmit}
          disabled={submitting}
          className="h-12 rounded-xl bg-[#F25C2A] items-center justify-center mb-3"
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text className="text-white font-semibold text-sm">Se connecter</Text>
          )}
        </Pressable>

        <Link href="/(auth)/register" asChild>
          <Pressable className="h-12 rounded-xl border border-slate-200 items-center justify-center">
            <Text className="text-[#17253D] font-medium text-sm">Créer un compte</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );
}
