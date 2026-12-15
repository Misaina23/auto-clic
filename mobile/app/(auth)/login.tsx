import { useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';

export default function SingleLoginScreen() {
  const { signIn } = useAuth();
  const params = useLocalSearchParams<{
    notice?: string;
    emailSent?: string;
    verificationUrl?: string;
  }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  return (
    <View className="flex-1 bg-[#F4F5F7] justify-center px-6">
      <View className="bg-white rounded-3xl p-6 border border-slate-200">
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
