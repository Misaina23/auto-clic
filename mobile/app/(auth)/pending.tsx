import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';

export default function PendingApprovalScreen() {
  const { user, refreshProfile, signOut } = useAuth();

  // Vérification automatique toutes les 4s : dès que l'admin approuve, accès direct sans se déconnecter
  useEffect(() => {
    const timer = setInterval(() => {
      void refreshProfile();
    }, 4000);
    return () => clearInterval(timer);
  }, [refreshProfile]);

  return (
    <View className="flex-1 bg-[#F4F5F7] justify-center px-6">
      <View className="bg-white rounded-3xl p-6 border border-slate-200 items-center">
        <Text className="text-xl font-bold text-[#17253D] mb-2">Demande en attente</Text>
        <Text className="text-sm text-slate-600 mb-2">{user?.email}</Text>
        <Text className="text-xs text-slate-500 text-center mb-6">
          Votre demande est en cours de vérification par l&apos;administrateur. L&apos;application
          s&apos;ouvrira automatiquement dès validation.
        </Text>

        <Pressable
          onPress={signOut}
          className="w-full h-12 rounded-xl border border-slate-200 items-center justify-center"
        >
          <Text className="text-[#17253D] font-medium text-sm">Se déconnecter</Text>
        </Pressable>
      </View>
    </View>
  );
}
