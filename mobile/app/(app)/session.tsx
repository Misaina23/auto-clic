import { useEffect, useRef, useState } from 'react';
import { NativeModules, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { apiFetch } from '../../src/services/api';

const { AfreeAutomationModule } = NativeModules;

interface AutomationConfig {
  packageName: string;
  likesLimit: number;
  shortsBeforeRefresh: number;
  skipToVideosIfFirstLiked: boolean;
  alreadyLikedVideosBeforeReopen: number;
  heartX: number;
  heartY: number;
}

interface SocialAppOption {
  label: string;
  packageName: string;
  installed?: boolean;
}

const DEFAULT_SOCIAL_APPS: SocialAppOption[] = [
  { label: 'AFREE', packageName: 'com.around.afree' },
  { label: 'TikTok', packageName: 'com.zhiliaoapp.musically' },
  { label: 'TikTok Lite', packageName: 'com.zhiliaoapp.musically.go' },
  { label: 'Instagram', packageName: 'com.instagram.android' },
  { label: 'YouTube', packageName: 'com.google.android.youtube' },
  { label: 'Facebook', packageName: 'com.facebook.katana' },
  { label: 'Facebook Lite', packageName: 'com.facebook.lite' },
  { label: 'Kwai', packageName: 'com.kwai.video' },
];

export default function MobileSessionScreen() {
  const { signOut } = useAuth();
  const [sessionLikes, setSessionLikes] = useState(0);
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(false);
  const [overlayEnabled, setOverlayEnabled] = useState(true);
  const [statusLabel, setStatusLabel] = useState("service d'accessibilité non activé");
  const [socialApps, setSocialApps] = useState<SocialAppOption[]>(DEFAULT_SOCIAL_APPS);
  const [config, setConfig] = useState<AutomationConfig>({
    packageName: 'com.around.afree',
    likesLimit: 5000,
    shortsBeforeRefresh: 20,
    skipToVideosIfFirstLiked: true,
    alreadyLikedVideosBeforeReopen: 100,
    heartX: 676,
    heartY: 984,
  });

  const lastSyncedRef = useRef<{ likes: number; x: number; y: number }>({
    likes: 0,
    x: 676,
    y: 984,
  });

  useEffect(() => {
    apiFetch<{ config: AutomationConfig; sessionLikes: number }>('/api/config')
      .then((res) => {
        setConfig(res.config);
        setSessionLikes(res.sessionLikes);
        lastSyncedRef.current = {
          likes: res.sessionLikes,
          x: res.config.heartX,
          y: res.config.heartY,
        };
      })
      .catch(() => {});

    AfreeAutomationModule?.getInstalledSocialApps?.()
      ?.then((apps: SocialAppOption[]) => {
        if (Array.isArray(apps) && apps.length > 0) {
          setSocialApps(apps);
        }
      })
      ?.catch(() => {});

    const timer = setInterval(() => {
      AfreeAutomationModule?.getStatus?.()
        ?.then(
          (native: {
            accessibilityEnabled: boolean;
            overlayEnabled?: boolean;
            sessionLikes: number;
            mode: string;
            heartX: number;
            heartY: number;
          }) => {
            setAccessibilityEnabled(Boolean(native.accessibilityEnabled));
            if (typeof native.overlayEnabled === 'boolean') {
              setOverlayEnabled(native.overlayEnabled);
            }
            setStatusLabel(
              !native.accessibilityEnabled
                ? "service d'accessibilité non activé"
                : native.mode !== 'IDLE'
                  ? 'en cours'
                  : 'prêt'
            );

            const likesChanged = native.sessionLikes !== lastSyncedRef.current.likes;
            const coordsChanged =
              native.heartX > 0 &&
              native.heartY > 0 &&
              (native.heartX !== lastSyncedRef.current.x ||
                native.heartY !== lastSyncedRef.current.y);

            if (native.sessionLikes >= 0) {
              setSessionLikes(native.sessionLikes);
            }
            if (coordsChanged) {
              setConfig((prev) => ({
                ...prev,
                heartX: native.heartX,
                heartY: native.heartY,
              }));
            }

            if (likesChanged || coordsChanged) {
              lastSyncedRef.current = {
                likes: native.sessionLikes,
                x: native.heartX,
                y: native.heartY,
              };
              void apiFetch('/api/session/sync', {
                method: 'POST',
                body: JSON.stringify({
                  sessionLikes: native.sessionLikes,
                  heartX: native.heartX,
                  heartY: native.heartY,
                  accessibilityEnabled: native.accessibilityEnabled,
                }),
              }).catch(() => {});
            }
          }
        )
        ?.catch(() => {});
    }, 2000);

    return () => clearInterval(timer);
  }, []);

  async function saveConfig(next: AutomationConfig) {
    setConfig(next);
    await apiFetch('/api/config', {
      method: 'PUT',
      body: JSON.stringify(next),
    }).catch(() => {});
  }

  async function resetSession() {
    AfreeAutomationModule?.resetSessionLikes?.();
    setSessionLikes(0);
    lastSyncedRef.current.likes = 0;
    await apiFetch('/api/session/reset', { method: 'POST' }).catch(() => {});
  }

  return (
    <ScrollView className="flex-1 bg-[#F4F5F7]" contentContainerClassName="p-5 pb-12">
      <View className="rounded-3xl bg-[#17253D] p-5 mb-4">
        <Text className="text-lg font-bold text-white">MISAINA Auto Like</Text>
        <Text className="text-xs text-slate-300 mt-1">{config.packageName}</Text>
      </View>

      <View className="rounded-3xl bg-white p-5 border border-slate-200 mb-4 flex-row items-center justify-between">
        <View>
          <Text className="text-xs text-slate-500">SESSION</Text>
          <Text className="text-3xl font-bold text-[#17253D]">{sessionLikes}</Text>
          <Text className="text-[11px] text-slate-500">LIKES ENVOYÉS</Text>
        </View>
        <View className="items-end">
          <Text className="text-xs text-slate-600 mb-1.5">Statut : {statusLabel}</Text>
          <Pressable onPress={() => void resetSession()}>
            <Text className="text-xs font-semibold text-[#F25C2A]">Réinitialiser</Text>
          </Pressable>
        </View>
      </View>

      {/* 01 / PRÉPARATION */}
      <View className="rounded-3xl bg-white p-5 border border-slate-200 mb-4">
        <Text className="text-sm font-bold text-[#17253D] mb-3">01. Préparation</Text>

        <Pressable
          onPress={() => AfreeAutomationModule?.openAccessibilitySettings?.()}
          className={`h-12 rounded-xl border items-center justify-center mb-2.5 ${
            accessibilityEnabled
              ? 'border-emerald-200 bg-emerald-50'
              : 'border-slate-200 bg-slate-50'
          }`}
        >
          <Text
            className={`text-sm font-semibold ${
              accessibilityEnabled ? 'text-emerald-800' : 'text-[#17253D]'
            }`}
          >
            {accessibilityEnabled ? 'Accessibilité activée' : "Configurer l'accessibilité"}
          </Text>
        </Pressable>

        {!overlayEnabled ? (
          <Pressable
            onPress={() => AfreeAutomationModule?.openOverlayPermission?.()}
            className="h-12 rounded-xl border border-orange-200 bg-orange-50 items-center justify-center mb-2.5"
          >
            <Text className="text-sm font-semibold text-[#F25C2A]">
              Autoriser l&apos;affichage flottant
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => AfreeAutomationModule?.openHeartGridOverlay?.()}
          className="h-12 rounded-xl border border-slate-200 bg-slate-50 items-center justify-center mb-2.5"
        >
          <Text className="text-sm font-semibold text-[#17253D]">
            Mesurer la position du cœur
          </Text>
        </Pressable>

        <Text className="text-xs font-mono text-slate-500 text-center">
          Position mesurée : X={config.heartX} px · Y={config.heartY} px
        </Text>
      </View>

      {/* 02 / PARAMÈTRES & RÉSEAU SOCIAL */}
      <View className="rounded-3xl bg-white p-5 border border-slate-200 mb-4">
        <Text className="text-sm font-bold text-[#17253D] mb-3">02. Paramètres</Text>

        <Text className="text-xs text-slate-600 mb-2">Réseau social cible</Text>
        <View className="flex-row flex-wrap gap-2 mb-3">
          {socialApps.map((app) => {
            const active = config.packageName === app.packageName;
            return (
              <Pressable
                key={app.packageName}
                onPress={() => void saveConfig({ ...config, packageName: app.packageName })}
                className={`px-3 py-2 rounded-xl border ${
                  active
                    ? 'border-[#F25C2A] bg-orange-50'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <Text
                  className={`text-xs font-semibold ${
                    active ? 'text-[#F25C2A]' : 'text-[#17253D]'
                  }`}
                >
                  {app.label}
                  {app.installed ? ' ✓' : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text className="text-xs text-slate-600 mb-1">Package cible</Text>
        <TextInput
          value={config.packageName}
          autoCapitalize="none"
          onChangeText={(v) => setConfig({ ...config, packageName: v.trim() })}
          className="h-11 rounded-xl border border-slate-200 px-3 text-sm mb-3"
        />

        <Text className="text-xs text-slate-600 mb-1">Limite de likes (0 = illimité)</Text>
        <TextInput
          value={String(config.likesLimit)}
          keyboardType="numeric"
          onChangeText={(v) => setConfig({ ...config, likesLimit: Number(v) || 0 })}
          className="h-11 rounded-xl border border-slate-200 px-3 text-sm mb-3"
        />

        <Text className="text-xs text-slate-600 mb-1">
          Shorts avant actualisation (0 = désactivé)
        </Text>
        <TextInput
          value={String(config.shortsBeforeRefresh)}
          keyboardType="numeric"
          onChangeText={(v) => setConfig({ ...config, shortsBeforeRefresh: Number(v) || 0 })}
          className="h-11 rounded-xl border border-slate-200 px-3 text-sm mb-3"
        />

        <View className="flex-row items-center justify-between py-2 mb-3">
          <Text className="text-xs text-slate-600 flex-1 pr-3">
            Passer aux Vidéos si le premier Short après actualisation est déjà liké
          </Text>
          <Switch
            value={config.skipToVideosIfFirstLiked}
            onValueChange={(val) =>
              void saveConfig({ ...config, skipToVideosIfFirstLiked: val })
            }
          />
        </View>

        <Text className="text-xs text-slate-600 mb-1">
          Vidéos déjà likées à la suite avant réouverture (0 = désactivé)
        </Text>
        <TextInput
          value={String(config.alreadyLikedVideosBeforeReopen)}
          keyboardType="numeric"
          onChangeText={(v) =>
            setConfig({ ...config, alreadyLikedVideosBeforeReopen: Number(v) || 0 })
          }
          className="h-11 rounded-xl border border-slate-200 px-3 text-sm mb-4"
        />

        <Pressable
          onPress={() => {
            void saveConfig(config);
            AfreeAutomationModule?.startShorts?.(config);
            setStatusLabel('en cours');
          }}
          className="h-12 rounded-xl bg-[#F25C2A] items-center justify-center mb-2"
        >
          <Text className="text-white font-semibold text-sm">Démarrer - Shorts</Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void saveConfig(config);
            AfreeAutomationModule?.startVideos?.(config);
            setStatusLabel('en cours');
          }}
          className="h-12 rounded-xl border border-slate-200 items-center justify-center mb-2"
        >
          <Text className="text-[#17253D] font-semibold text-sm">Démarrer - Vidéos</Text>
        </Pressable>

        <View className="flex-row gap-2 mb-3">
          <Pressable
            onPress={() => {
              void saveConfig(config);
              AfreeAutomationModule?.testOneReel?.(config);
            }}
            className="flex-1 h-11 rounded-xl border border-slate-200 items-center justify-center"
          >
            <Text className="text-xs font-medium text-[#17253D]">Tester 1 reel</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              AfreeAutomationModule?.stopAutomation?.();
              setStatusLabel('prêt');
            }}
            className="flex-1 h-11 rounded-xl border border-slate-200 items-center justify-center"
          >
            <Text className="text-xs font-medium text-[#17253D]">Arrêter</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => void signOut()}
          className="h-11 rounded-xl border border-slate-200 items-center justify-center"
        >
          <Text className="text-[#17253D] font-medium text-sm">Se déconnecter</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
