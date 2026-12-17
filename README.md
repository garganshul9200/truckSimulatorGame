# Truck Journey 3D

Offline cargo-driving game: haul freight across countryside, mountains, mud, snow, city, and desert. 40 missions in 6 worlds, 6 trucks, and 13 liveries. Built as a React + Three.js web game and packaged for Android with Capacitor.

Progress is saved on the device. The Android build shows AdMob ads (banner on menus, interstitial between missions, rewarded for bonuses). There are no in-app purchases.

## Requirements

- Node.js 22 or newer
- For Android builds: Android Studio with Android SDK 36 and JDK 21

## Run in the browser

```bash
npm install
npm run dev
```

Ads in the browser are a local test overlay. Keyboard and on-screen controls both work.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck and production web build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run android:sync` | Production web build with every truck and mission unlocked, then copy into the Android project |
| `npm run android:open` | Open the Android project in Android Studio |
| `npm run android:apk` | Debug APK (`android/app/build/outputs/apk/debug/`) with everything unlocked |
| `npm run android:release` | Signed release bundle (`.aab`) with live ad units |
| `npm run assets` | Regenerate the Android icon and splash from `assets/` |
| `npm run verify` | Gameplay checks in `scripts/verify-gameplay.mjs` |
| `npm run clean` | `./gradlew clean` inside `android/` |

`VITE_UNLOCK_ALL=true` (set by the debug Android scripts) unlocks every truck and mission. `VITE_ADS_TEST` defaults to test ad units; `npm run android:release` sets it to `false`.

## Project layout

```
src/            React UI and the Three.js driving engine
src/ads/        AdMob config and frequency rules
src/data/       Trucks, levels, and terrains
android/        Capacitor Android project
assets/         Source icon and splash
store-listing/  Play Store icon, feature graphic, screenshots, and listing text
website/        Firebase Hosting site: landing page, privacy policy, terms, app-ads.txt
unity/          Older Unity port, not used for this release
```

Package name: `com.truckSimulator.game` (`capacitor.config.ts`). Version `1.0.0` is `versionName` in `android/app/build.gradle` and `APP_VERSION` in `src/appInfo.ts`. Bump `versionCode` by 1 on every Play upload.

## Website

The public site lives in `website/` and deploys with Firebase Hosting (`truck-journey-3d`). Pages: `/`, `/privacy-policy`, `/terms`, and `/app-ads.txt`. Deploy steps are in [website/README.md](website/README.md). After the first deploy, put the live privacy URL in `PRIVACY_POLICY_URL` in `src/appInfo.ts` (it is still a placeholder).

Publishing steps, signing, and AdMob setup are in [PLAY_STORE_GUIDE.md](PLAY_STORE_GUIDE.md). The privacy policy page is [website/public/privacy-policy.html](website/public/privacy-policy.html).
