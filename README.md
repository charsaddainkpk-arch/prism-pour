# Prism Pour Android

Capacitor Android project for Prism Pour.

## Current status

- Capacitor Android platform initialized.
- Package ID: `com.khanstudio.prismpour`
- App name: `Prism Pour`
- Prism Pour source extracted into the local `www/` bundle.
- Capacitor is configured to package local assets; it no longer depends on the live Worker URL.
- Existing engine and progress tests pass.
- AdMob is not integrated yet.

## Source and offline behavior

The bundled source includes the game HTML, CSS, JavaScript modules, service worker, manifest, assets, and tests. This is now the correct foundation for offline Android packaging. The Android WebView still needs device testing to confirm service-worker behavior and audio/offline details.

## Commands

```bash
npm install
npm test
npx cap sync android
npx cap open android
```

To build a debug APK from a machine with Java 21 and Android SDK API 36 plus Build Tools 35 installed:

```bash
cd android
./gradlew assembleDebug
```

The output will be under `android/app/build/outputs/apk/debug/`.

## Current build note

The Capacitor project generation and sync complete successfully. The current sandbox has the Android SDK installed but has not accepted the required API 36 and Build Tools 35 licenses, so the debug APK build must be completed in Android Studio or another machine after accepting those licenses.

## Next implementation steps

1. Add the Android AdMob SDK/plugin with test rewarded-ad IDs.
2. Connect rewarded ads to hints/coins.
3. Add consent/privacy handling.
4. Test touch, offline mode, progress persistence, audio, and app resume on a physical Android device.
5. Generate a signed release APK for direct distribution.

## Build from a phone with GitHub Actions

The repository includes `.github/workflows/build-apk.yml`. Upload this project to a GitHub repository from your phone, open the **Actions** tab, select **Build Prism Pour APK**, and run the workflow. GitHub builds the APK in the cloud and makes it available under the workflow run’s **Artifacts** section.

The workflow creates a debug APK for testing. A signed release APK will require a keystore and GitHub Secrets later.
