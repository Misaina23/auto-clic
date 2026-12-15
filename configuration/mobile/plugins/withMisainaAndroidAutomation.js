const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
  withStringsXml,
} = require('expo/config-plugins');

const KOTLIN_FILES = [
  'AfreeAccessibilityService.kt',
  'AfreeOverlayService.kt',
  'AfreeAutomationModule.kt',
  'AfreeAutomationPackage.kt',
];

function withMisainaAndroidAutomation(config) {
  // 1. Add accessibility description string resource
  config = withStringsXml(config, (mod) => {
    const strings = mod.modResults.resources.string || [];
    if (!strings.some((item) => item.$.name === 'afree_accessibility_description')) {
      strings.push({
        $: { name: 'afree_accessibility_description' },
        _: 'Permet à MISAINA Auto Like (MLIKE) d’exécuter vos gestes tactiles et swipes sur l’application cible configurée.',
      });
    }
    mod.modResults.resources.string = strings;
    return mod;
  });

  // 2. Inject AccessibilityService, OverlayService, and real social <queries> into AndroidManifest.xml
  const SOCIAL_PACKAGES = [
    'com.around.afree',
    'com.zhiliaoapp.musically',
    'com.ss.android.ugc.trill',
    'com.zhiliaoapp.musically.go',
    'com.instagram.android',
    'com.google.android.youtube',
    'com.facebook.katana',
    'com.facebook.lite',
    'com.kwai.video',
    'com.twitter.android',
  ];

  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;

    manifest.queries = manifest.queries || [{}];
    const queries = manifest.queries[0];
    queries.package = queries.package || [];
    for (const pkg of SOCIAL_PACKAGES) {
      if (!queries.package.some((p) => p.$?.['android:name'] === pkg)) {
        queries.package.push({ $: { 'android:name': pkg } });
      }
    }
    queries.intent = queries.intent || [];
    if (
      !queries.intent.some(
        (i) => i.action?.[0]?.$?.['android:name'] === 'android.intent.action.MAIN'
      )
    ) {
      queries.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
      });
    }

    const app = manifest.application?.[0];
    if (app) {
      app.service = app.service || [];

      if (!app.service.some((s) => s.$?.['android:name'] === '.AfreeAccessibilityService')) {
        app.service.push({
          $: {
            'android:name': '.AfreeAccessibilityService',
            'android:exported': 'false',
            'android:label': 'MISAINA Auto Like',
            'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.accessibilityservice',
                'android:resource': '@xml/accessibility_service_config',
              },
            },
          ],
        });
      }

      if (!app.service.some((s) => s.$?.['android:name'] === '.AfreeOverlayService')) {
        app.service.push({
          $: {
            'android:name': '.AfreeOverlayService',
            'android:exported': 'false',
            'android:foregroundServiceType': 'specialUse',
          },
          property: [
            {
              $: {
                'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
                'android:value': 'Floating accessibility control overlay',
              },
            },
          ],
        });
      }
    }

    return mod;
  });

  // 3. Register AfreeAutomationPackage() in MainApplication.kt
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('AfreeAutomationPackage')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /PackageList\(this\)\.packages\.apply\s*\{/,
        'PackageList(this).packages.apply {\n              add(AfreeAutomationPackage())'
      );
    }
    return mod;
  });

  // 4. Copy Kotlin sources and accessibility_service_config.xml into prebuilt android/
  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const srcAndroidDir = path.join(projectRoot, 'android');
      const androidAppDir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main');

      const kotlinTargetDir = path.join(androidAppDir, 'java', 'com', 'misaina', 'autolike');
      fs.mkdirSync(kotlinTargetDir, { recursive: true });
      for (const fileName of KOTLIN_FILES) {
        const fromPath = path.join(srcAndroidDir, fileName);
        if (fs.existsSync(fromPath)) {
          fs.copyFileSync(fromPath, path.join(kotlinTargetDir, fileName));
        }
      }

      const xmlTargetDir = path.join(androidAppDir, 'res', 'xml');
      fs.mkdirSync(xmlTargetDir, { recursive: true });
      const xmlFrom = path.join(srcAndroidDir, 'res', 'xml', 'accessibility_service_config.xml');
      if (fs.existsSync(xmlFrom)) {
        fs.copyFileSync(xmlFrom, path.join(xmlTargetDir, 'accessibility_service_config.xml'));
      }

      return mod;
    },
  ]);

  return config;
}

module.exports = withMisainaAndroidAutomation;
