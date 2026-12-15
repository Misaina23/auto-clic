import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, Text, TextInput, View } from 'react-native';
import { apiFetch } from '../../src/services/api';

export default function RegisterRequestScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    setError(null);
    setMessage(null);
    if (password !== confirm) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    try {
      const res = await apiFetch<{
        message: string;
        emailSent?: boolean;
        verificationUrl?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      router.replace({
        pathname: '/(auth)/login',
        params: {
          notice: res.message,
          emailSent: res.emailSent ? '1' : '0',
          verificationUrl: res.verificationUrl || '',
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la demande');
    }
  }

  return (
    <View className="flex-1 bg-[#F4F5F7] justify-center px-6">
      <View className="bg-white rounded-3xl p-6 border border-slate-200">
        <Text className="text-2xl font-bold text-[#17253D] text-center mb-2">
          Demander un compte
        </Text>
        <Text className="text-xs text-slate-500 text-center mb-5">
          Créez un compte avec votre e-mail. Vérifiez le lien reçu, puis attendez l&apos;approbation
          de l&apos;administrateur.
        </Text>

        {error ? <Text className="text-xs text-red-600 mb-3">{error}</Text> : null}
        {message ? <Text className="text-xs text-emerald-700 mb-3">{message}</Text> : null}

        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="Adresse e-mail"
          className="h-12 rounded-xl bg-slate-100 px-4 text-sm mb-3"
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="Mot de passe"
          className="h-12 rounded-xl bg-slate-100 px-4 text-sm mb-3"
        />
        <TextInput
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
          placeholder="Confirmer le mot de passe"
          className="h-12 rounded-xl bg-slate-100 px-4 text-sm mb-5"
        />

        <Pressable
          onPress={onSubmit}
          className="h-12 rounded-xl bg-[#F25C2A] items-center justify-center mb-3"
        >
          <Text className="text-white font-semibold text-sm">Envoyer la demande</Text>
        </Pressable>

        <Pressable
          onPress={() => router.replace('/(auth)/login')}
          className="h-12 rounded-xl border border-slate-200 items-center justify-center"
        >
          <Text className="text-[#17253D] font-medium text-sm">J&apos;ai déjà un compte</Text>
        </Pressable>
      </View>
    </View>
  );
}
