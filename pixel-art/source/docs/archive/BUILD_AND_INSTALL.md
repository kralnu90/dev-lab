# Build & install Kralnu Pixel Labs on Android

The APK is built for free by GitHub Actions every time code is pushed. You
download it and sideload it. No Play Store, no paid services.

> 💰 **Cost check:** GitHub Actions is free for public repositories. Nothing
> in this guide costs money.

---

## 1. One-time: create your signing key (on the Pop!_OS laptop)

Android only lets an app update over an older install if both are signed with
the **same key**. Without your own key, each build gets a random debug key and
you'd have to uninstall (losing local sprites) to update. The same key is also
registered with Google in Phase 4 for Drive sign-in.

```bash
sudo apt install openjdk-21-jdk-headless      # provides `keytool`
mkdir -p ~/kralnu-keys && cd ~/kralnu-keys
keytool -genkeypair -v \
  -keystore kralnu-pixel-labs.keystore \
  -alias kpl -keyalg RSA -keysize 4096 -validity 36500
```

It asks for a password (use a strong one, for both the store and the key) and
some name fields (anything is fine; they're not shown anywhere).

> ⚠️ **Back up `kralnu-pixel-labs.keystore` and its password** (password manager
> + a USB stick). If you lose it you can't update the installed app without
> uninstalling it.
>
> ⚠️ **Never** put the keystore in the repo, Google Drive, or a chat. The
> `.gitignore` blocks `*.keystore`/`*.jks`, and CI fails if one is ever committed.

## 2. One-time: give the key to GitHub Actions (encrypted secrets)

1. Turn the keystore into text and copy it to the clipboard:
   ```bash
   sudo apt install xclip
   base64 -w0 ~/kralnu-keys/kralnu-pixel-labs.keystore | xclip -selection clipboard
   ```
2. On GitHub open **kralnu90/pixel-editor → Settings → Secrets and variables →
   Actions → New repository secret** and add these four:

   | Name | Value |
   |---|---|
   | `KPL_KEYSTORE_BASE64` | paste the clipboard (one long line) |
   | `KPL_KEYSTORE_PASSWORD` | your keystore password |
   | `KPL_KEY_ALIAS` | `kpl` |
   | `KPL_KEY_PASSWORD` | your key password (same as above if you used one) |

3. Clear the clipboard afterwards: `echo -n | xclip -selection clipboard`.

Secrets are encrypted, never printed in logs and are not given to pull requests
from forks. Until they're set, CI still builds, but a **debug** APK (file name
ends in `-debug`), with a warning.

## 3. Download the APK

1. Open **github.com/kralnu90/pixel-editor → Actions → Build Android APK**.
2. Click the newest green run for the branch you want.
3. Under **Artifacts**, download **kralnu-pixel-labs-apk** (a zip) and unzip it.
   You need to be signed in to GitHub. You can do this straight from Chrome on
   the phone/tablet, or on the laptop and copy the file over.

> Artifacts on a public repo can be downloaded by any signed-in GitHub user.
> That's fine: the APK contains no secrets, tokens or personal data.

When a version is tagged (e.g. `v0.1.0`), the APK is also attached to a
**Release**, which is where the in-app "Update" button points.

## 4. Install on the Pixel phone and the tablet

1. Open the `.apk` from **Files** (or the Chrome download notification).
2. Android asks to allow **Install unknown apps** for that app (Files/Chrome):
   allow it.
3. Tap **Install**. If Play Protect says *"unrecognised developer"*, tap
   **More details → Install anyway**. (It's your own app, not on the Play Store.)
4. Open **Kralnu Pixel Labs** from the app drawer.

**Updating:** install the newer APK over the top. Your sprites stay, as long as
both builds were signed with your key.

**With a USB cable instead (optional):**
```bash
sudo apt install adb
# On the device: Settings → About → tap "Build number" 7× → Developer options → USB debugging
adb install -r kralnu-pixel-labs-v0.1.0.apk
```

> ⚠️ Until Drive sync arrives (Phase 4), sprites are stored only inside the app.
> **Uninstalling deletes them.** Use *Sprite menu → Export PNG* for anything you
> want to keep.

## 5. Optional: build on the laptop instead of GitHub

1. Install **Android Studio** (free) from developer.android.com, open it once
   and let it install the SDK. Then:
   ```bash
   echo 'export ANDROID_HOME=$HOME/Android/Sdk' >> ~/.bashrc && source ~/.bashrc
   ```
2. Create `android/keystore.properties` (git-ignored, never commit it):
   ```properties
   storeFile=/home/YOU/kralnu-keys/kralnu-pixel-labs.keystore
   storePassword=...
   keyAlias=kpl
   keyPassword=...
   ```
3. Build:
   ```bash
   npm ci
   npm run android:sync
   cd android && ./gradlew assembleRelease
   # → android/app/build/outputs/apk/release/app-release.apk
   ```

## Releasing a new version (checklist)

1. Bump the version in `package.json`, `src/app/version.ts` and `version.json`
   (Android takes its version from `package.json` automatically).
2. Add the changes to `src/app/changelog.ts` (What's New).
3. Update `NOTES.md`.
4. Merge to `main`, then tag: `git tag v0.2.0 && git push origin v0.2.0`.
   The app checks `version.json` on `main` and shows the update banner.
