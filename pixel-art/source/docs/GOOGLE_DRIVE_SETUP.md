> **Kralnu Dev Lab:** these steps were written for the old standalone app (`com.kralnugames.pixellabs`). For Pixel Art inside the **Dev Lab Android app**, make one more Android client in the same Google Cloud project with package name **`com.kralnugames.devlab`** and the SHA-1 of the Dev Lab's release key; the Web client ID you already have stays the same.

# Google Drive setup (free, no billing account)

This connects the app to your **Kralnu Games Google account**. You make a
free Google Cloud project with three OAuth "clients":

| Client | Used by | Secret? |
|---|---|---|
| **Web application** | the app (its ID is pasted into the app) | its ID is public, not a secret |
| **Android** | lets Android sign in to the app (package name + signing-key fingerprint) | no secret |
| **Desktop app** | rclone on the Pop!_OS laptop | has a client secret: keep it in `rclone.conf` only |

All three live in the **same project**. That's what makes Aseprite files saved
through rclone visible to the app with the narrow `drive.file` permission
(option C).

> 💰 **Cost:** none. Don't add a billing account: the Drive API's free quota is
> far more than one person needs. If Google ever asks for a card for anything in
> this guide, stop and check with me first.
>
> 🔒 Never commit the Desktop client's secret, `rclone.conf`, or any
> downloaded `client_secret_*.json`. The repo's `.gitignore` and CI secret
> scan block them, but keep them out of the project folder anyway.

**Before you start:** the signing key from
[BUILD_AND_INSTALL.md](archive/BUILD_AND_INSTALL.md) steps 1–2 must exist, because the
Android client needs its fingerprint. Debug APKs (different key every build)
**can't** sign in to Google.

Signed in to Google Cloud as your **Kralnu Games** account the whole time.
(Google renames menu items now and then; if a name differs slightly, look for
the closest match.)

## 1. Create the project

1. Go to **console.cloud.google.com** and accept the terms if asked.
2. Top bar → project picker → **New project**.
   - Name: `Kralnu Pixel Labs`
   - Organisation/location: leave as **No organisation**.
3. **Create**, then make sure the new project is selected in the top bar.
   If you're ever asked to "enable billing", **skip it**.

## 2. Turn on the Google Drive API

1. **☰ → APIs & Services → Library**.
2. Search **Google Drive API** → **Enable**.

## 3. Set up the sign-in screen (Google Auth Platform)

1. **☰ → APIs & Services → OAuth consent screen** (it may open as
   **Google Auth Platform**) → **Get started**.
2. **App information:** App name `Kralnu Pixel Labs`, support email = your
   Kralnu Games address. **Next**.
3. **Audience:** **External**. **Next**.
4. **Contact information:** your Kralnu Games address. **Next**, agree, **Create**.
5. **Data access → Add or remove scopes:** tick
   `.../auth/drive.file` ("See, edit, create and delete only the specific
   Google Drive files you use with this app"). **Update → Save**.
   Don't add any other Drive scope.
6. **Branding** (Google now requires this before **Publish app** turns on):
   - App home page: `https://kralnugames.com/pixel-labs/`
   - Privacy policy: `https://kralnugames.com/pixel-labs/privacy/`
   - Terms of service: `https://kralnugames.com/pixel-labs/terms/`
   - Authorized domains → **Add domain**: `kralnugames.com`
   - **Leave the logo empty** (a logo triggers Google's verification review).
   - **Save.**
   If Publish app still stays greyed out, carry on in **Testing** for now. Everything
   works; you just reconnect every 7 days.
7. **Audience → Publishing status → Publish app → Confirm.** The status should
   read **In production**.
   - This is what stops Google signing you out every 7 days (that only
     happens in "Testing").
   - Because `drive.file` is a *non-sensitive* scope and you didn't upload a
     logo, Google doesn't need to verify the app. (You may see an "unverified
     app" notice once when signing in: tap **Advanced → Go to Kralnu Pixel
     Labs**.)

## 4. Create the Web client (for the app)

1. **Clients → Create client** (or **Credentials → Create credentials → OAuth
   client ID**).
2. Type: **Web application**. Name: `Kralnu Pixel Labs – app`.
3. Leave the URIs empty. **Create**.
4. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). You'll paste
   it into the app. Ignore the secret shown for this client; the app
   doesn't use it.

## 5. Create the Android client

1. On the laptop, get your signing key's SHA-1 fingerprint:
   ```bash
   keytool -list -v -keystore ~/kralnu-keys/kralnu-pixel-labs.keystore -alias kpl | grep SHA1
   ```
2. **Clients → Create client** → type **Android**.
   - Name: `Kralnu Pixel Labs – Android`
   - Package name: `com.kralnugames.pixellabs`
   - SHA-1 certificate fingerprint: paste the `SHA1:` value.
3. **Create.** There's nothing to copy: Google matches the app by package name +
   fingerprint.

## 6. Create the Desktop client (for rclone on the laptop)

1. **Clients → Create client** → type **Desktop app**, name
   `Kralnu Pixel Labs – rclone` → **Create**.
2. Note the **Client ID** and **Client secret**. You'll type them into
   `rclone config` on the laptop ([POPOS_DRIVE.md](POPOS_DRIVE.md)). Don't save
   them anywhere else (no notes, no repo, no Drive).

## 7. Connect the app (phone, then tablet)

1. Install a **signed** APK (built after the signing secrets were added).
2. App → **Settings → Google Drive**.
3. Paste the **Web client ID** from step 4.
4. Check the device name (`phone` / `tablet`; it's used in conflict copies).
5. **Connect Google account** → pick the Kralnu Games account → allow access.
6. The app creates these folders in your Drive and syncs:
   ```
   Pixel Projects/
     projects/     ← your sprites as .aseprite files
     snapshots/    ← snapshot backups
     palettes/     ← custom palettes as .gpl
     templates/
   Game Assets/    ← game-ready exports (Export → Drive · Game Assets)
   ```
7. Repeat on the tablet with the same Web client ID.

## 8. First test: does option C work?

This checks the one thing Google's docs don't promise in so many words: that
rclone (Desktop client) and the app (Android client) count as the same app.

1. After the phone has synced once, set up rclone on the laptop
   ([POPOS_DRIVE.md](POPOS_DRIVE.md)).
2. On the laptop, `ls ~/KralnuDrive/Pixel\ Projects/projects` should list the
   phone's sprites. ✅ = rclone sees the app's files.
3. In Aseprite, save a **new** sprite into that folder, e.g. `laptop-test.aseprite`.
4. On the phone, go to the home screen (or tap **Sync now**). `laptop-test`
   should appear. ✅ = the app sees rclone's files.

If either check fails, tell me. The fallback is the full `drive` scope (it can
see everything in that dedicated account), which needs a small app update.

## Troubleshooting

- **"Developer error" / sign-in closes immediately:** the Android client's
  package name or SHA-1 doesn't match the installed APK. Check it's a signed
  build and the SHA-1 is from `kralnu-pixel-labs.keystore`.
- **Used the wrong client ID:** the app needs the **Web** client ID, not the
  Android one.
- **Signed out every week:** the consent screen is still in **Testing**.
  Publish it (step 3.7).
- **Sync says offline on hotspot:** it retries automatically on the next
  launch/resume/home screen. Only metadata (a few KB) is fetched unless a file
  actually changed.
