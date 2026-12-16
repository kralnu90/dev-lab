# Google Drive setup for Pixel Art (free, no billing account)

Pixel Art in the **Kralnu Dev Lab Android app** can sync your sprites, snapshots and palettes with your
**Kralnu Games Google account**. Google needs to know about the app first: a free Google Cloud project with three
OAuth "clients":

| Client | Used by | Secret? |
|---|---|---|
| **Web application** | Pixel Art (its ID is pasted into Pixel Art's settings) | its ID is public, not a secret |
| **Android** | lets the Dev Lab app sign in (package name + signing-key fingerprint) | no secret |
| **Desktop app** | rclone on the Pop!_OS laptop | has a client secret: keep it in `rclone.conf` only |

All three live in the **same project**. That's what lets Aseprite files saved through rclone show up in Pixel Art
with the narrow `drive.file` permission.

> 💰 **Cost:** none. Don't add a billing account: the Drive API's free quota is far more than one person needs. If
> Google ever asks for a card for anything in this guide, stop and check with Claude first.
>
> 🔒 Never commit the Desktop client's secret, `rclone.conf`, any downloaded `client_secret_*.json` or the
> keystore. The lab's secret scan blocks them, but keep them out of the project folder anyway.

## Status (16 Dec 2026)

Done: the **Kralnu Pixel Labs** project (Kralnu account) has the Web client (`Kralnu Pixel Labs - app`, its ID goes into
Pixel Art), the rclone Desktop client, the old standalone app's Android client (`com.kralnugames.pixellabs`, left as it
is), and **`Kralnu Dev Lab - Android`** (`com.kralnugames.devlab`, SHA-1
`6B:28:B4:A8:DF:65:FF:65:C3:97:59:E0:24:0F:07:70:A3:A2:12:41`). The sign-in screen is In production. The app needs
v0.27.1 or later (MainActivity passes Google's authorisation result to the sign-in plugin).

## Already done? (28 Nov 2026)

You made the project, turned on the Drive API, set up the sign-in screen and made the Web and Desktop (rclone)
clients on 28 Nov 2026, for Pixel Art when it was still its own app. **All of that still works for the Dev Lab:
keep it.** Only the **Android** client is new, because the Dev Lab app has its own package name and signing key:
do [step 5](#5-create-the-android-client-for-the-dev-lab-app), then [step 7](#7-connect-pixel-art-phone-then-tablet).
Optionally rename what the sign-in screen shows (step 3.2) to `Kralnu Dev Lab`.

The rest is for setting it up from nothing.

## 1. Create the project

1. Go to **console.cloud.google.com**, signed in as your **Kralnu Games** account, and accept the terms if asked.
2. Top bar → project picker → **New project**. Name: `Kralnu Dev Lab`. Organisation: **No organisation**.
3. **Create**, then select the new project in the top bar. If you're ever asked to "enable billing", **skip it**.

(Google renames menu items now and then; if a name differs slightly, look for the closest match.)

## 2. Turn on the Google Drive API

**☰ → APIs & Services → Library** → search **Google Drive API** → **Enable**.

## 3. Set up the sign-in screen (Google Auth Platform)

1. **☰ → APIs & Services → OAuth consent screen** (it may open as **Google Auth Platform**) → **Get started**.
2. **App information:** App name `Kralnu Dev Lab`, support email = your Kralnu Games address. **Next**.
3. **Audience:** **External**. **Next**.
4. **Contact information:** your Kralnu Games address. **Next**, agree, **Create**.
5. **Data access → Add or remove scopes:** tick `.../auth/drive.file` ("See, edit, create and delete only the
   specific Google Drive files you use with this app"). **Update → Save**. Don't add any other Drive scope.
6. **Branding** (needed before **Publish app** turns on): app home page `https://kralnugames.com/`, a privacy
   policy and terms page on kralnugames.com, authorised domain `kralnugames.com`. **Leave the logo empty** (a logo
   triggers Google's verification review). **Save.** If Publish app stays greyed out, carry on in **Testing**:
   everything works, you just reconnect every 7 days.
7. **Audience → Publishing status → Publish app → Confirm** ("In production"). That stops Google signing you out
   every 7 days. `drive.file` is a non-sensitive scope, so no verification is needed (you may see an "unverified
   app" notice once: **Advanced → Go to Kralnu Dev Lab**).

## 4. Create the Web client (for Pixel Art)

1. **Clients → Create client** → type **Web application**, name `Kralnu Dev Lab – Pixel Art`. Leave the URIs
   empty. **Create**.
2. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). You'll paste it into Pixel Art. Ignore the
   secret shown for this client; Pixel Art doesn't use it.

## 5. Create the Android client (for the Dev Lab app)

1. Get the SHA-1 fingerprint of the Dev Lab's release key. It's `6B:28:B4:A8:DF:65:FF:65:C3:97:59:E0:24:0F:07:70:A3:A2:12:41`
   (read from the signed release APK's v2 signing block on 16 Dec 2026; the keystore file itself isn't needed). With
   your own copy of the keystore you can check it: `keytool -list -v -keystore /path/to/dev-lab-release.jks | grep SHA1`.
   Without one, `apksigner verify --print-certs kralnu-dev-lab-vX.apk` (Android build-tools) prints it from any release APK.
2. **Clients → Create client** → type **Android**.
   - Name: `Kralnu Dev Lab – Android`
   - Package name: `com.kralnugames.devlab`
   - SHA-1 certificate fingerprint: paste the `SHA1:` value.
3. **Create.** There's nothing to copy: Google matches the app by package name + fingerprint.

Only APKs from the dev-lab **releases** are signed with that key. Test APKs from branch builds are unsigned and
**can't** sign in to Google.

## 6. Create the Desktop client (for rclone on the laptop)

1. **Clients → Create client** → type **Desktop app**, name `Kralnu Dev Lab – rclone` → **Create**.
2. Note the **Client ID** and **Client secret** and type them into `rclone config` on the laptop
   ([POPOS_DRIVE.md](POPOS_DRIVE.md)). Don't save them anywhere else (no notes, no repo, no Drive).

## 7. Connect Pixel Art (phone, then tablet)

1. Install the Dev Lab app from the latest [dev-lab release](https://github.com/kralnu90/dev-lab/releases/latest).
2. Open 🎨 Pixel Art → **Settings → Google Drive**.
3. Paste the **Web client ID** (step 4).
4. Check the device name (`phone` / `tablet`; it's used in conflict copies).
5. **Connect Google account** → pick the Kralnu Games account → allow access.
6. Pixel Art makes these folders in your Drive and syncs:
   ```
   Pixel Projects/
     projects/     ← your sprites as .aseprite files
     snapshots/    ← snapshot backups
     palettes/     ← custom palettes as .gpl
     templates/
   Game Assets/    ← game-ready exports (Export → Drive · Game Assets)
   ```
7. Repeat on the tablet with the same Web client ID.

## 8. First test: do the laptop and the app see each other's files?

1. After the phone has synced once, set up rclone on the laptop ([POPOS_DRIVE.md](POPOS_DRIVE.md)).
2. On the laptop, `ls ~/KralnuDrive/Pixel\ Projects/projects` should list the phone's sprites. ✅ = rclone sees
   Pixel Art's files.
3. In Aseprite, save a **new** sprite into that folder, e.g. `laptop-test.aseprite`.
4. On the phone, open Pixel Art's home screen (or tap **Sync now**). `laptop-test` should appear. ✅ = Pixel Art
   sees rclone's files.

If either check fails, tell Claude. The fallback is the full `drive` scope (fine in a dedicated account), which
needs a small update to Pixel Art.

## Troubleshooting

- **"Developer error" / sign-in closes straight away:** the Android client's package name or SHA-1 doesn't match
  the installed app. It must be `com.kralnugames.devlab`, a release APK, and the SHA-1 of the Dev Lab keystore.
- **Used the wrong client ID:** Pixel Art needs the **Web** client ID, not the Android one.
- **Signed out every week:** the sign-in screen is still in **Testing**. Publish it (step 3.7).
- **Sync says offline on hotspot:** it retries on the next launch, resume or home screen. Only a few KB of
  metadata is fetched unless a file actually changed.
