# Truck Journey 3D — website (Firebase Hosting)

Static site: landing page, Privacy Policy and Terms & Conditions.

| Page | URL path |
|---|---|
| Landing | `/` |
| Privacy Policy | `/privacy-policy` (also `/privacy`) |
| Terms & Conditions | `/terms` (also `/terms-and-conditions`) |
| AdMob verification | `/app-ads.txt` |

## Deploy (run from your Mac terminal)

```bash
npm install -g firebase-tools        # once
firebase login                       # once, opens the browser
cd ~/Desktop/truck-journey-3d/website

# First time only — pick ONE:
firebase projects:create truck-journey-3d    # if the ID is taken, choose another and edit .firebaserc
# or: firebase use --add                       # to pick an existing Firebase project

firebase deploy --only hosting
```

The site goes live at `https://<project-id>.web.app` — privacy link: `https://<project-id>.web.app/privacy-policy`.

Preview locally first: `firebase emulators:start --only hosting` (or `firebase serve`) → http://localhost:5000

## After the first deploy
1. Put the privacy URL in `src/appInfo.ts` (`PRIVACY_POLICY_URL`) and rebuild the app.
2. Play Console → App content → Privacy policy → paste the same URL.
3. Play Console → Store settings → Website → `https://<project-id>.web.app` (needed for app-ads.txt).
4. Fill in `public/app-ads.txt` with your AdMob publisher line and redeploy.
