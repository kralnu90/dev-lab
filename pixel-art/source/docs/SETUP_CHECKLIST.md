# Your to-do list (one-time setup)

> ✅ **All done (2026-11-28).** Every step below was completed and confirmed
> working on the real phone, tablet and laptop. Kept for reference if you
> ever set it up again.

Everything that could be done without your laptop or accounts is built and
tested (72 automated tests plus browser run-throughs). These steps need you.
Do them in this order; times are rough.

## 🏠 On the laptop (~45 min)

- [x] **1. Signing key + GitHub secrets** (10 min) –
  [BUILD_AND_INSTALL.md](BUILD_AND_INSTALL.md) steps 1–2.
  Then GitHub → **Actions → Build Android APK → Run workflow** (on branch
  `ccr-aa80484e-ebo59u`) to get a **signed** APK (no `-debug` in the name).
  - Before installing it: **export anything you want to keep** from the debug
    app (Sprite menu → Export → Aseprite file), then uninstall the debug app.
    From now on, updates install over the top and keep your sprites.
- [x] **2. Check the test file in Aseprite** (5 min) –
  [TESTING.md](TESTING.md) → "Check the test file in Aseprite".
- [x] **3. Google Cloud project, free, no billing** (15 min) –
  [GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md) steps 1–6.
  Remember: consent screen **In production**, scope **drive.file** only.
- [x] **4. Connect the phone and the tablet** (5 min) – same guide, step 7.
- [x] **5. rclone on the laptop** (10 min) – [POPOS_DRIVE.md](POPOS_DRIVE.md)
  option A, then the **option C check** in GOOGLE_DRIVE_SETUP.md step 8.
  **Tell me whether both ✅ checks passed.**
- [x] **6. Real sync test** (5 min) – [TESTING.md](TESTING.md) → "Sync test".

## 📱 Anywhere (phone is fine)

- [x] **7. GitHub token for kralnu-originals** (5 min) –
  [GITHUB_TOKEN.md](GITHUB_TOKEN.md), then its "Testing publishing" steps.
- [x] **8. Bluetooth pairing** (optional, 3 min) –
  [BLUETOOTH_POPOS.md](BLUETOOTH_POPOS.md).
- [x] **9. Decide:** shall I open a pull request to merge this branch into
  `main` and tag a release? That makes the in-app **update banner** and
  **Get Latest Version** work (they read `version.json` on `main`).

## 💬 Tell me afterwards

- The option C result (step 5).
- How it feels on the real phone and tablet: gesture timing (two/three-finger
  taps), button sizes, stylus mode, cursor-mode speed, timeline on the phone.
- Anything in Aseprite that looks different from the app.

## What hasn't been tried on real hardware yet

These are built and tested against fakes/simulations, but need your devices
and accounts to confirm:

- Google sign-in on Android and real Drive sync (needs steps 1, 3, 4).
- Real GitHub API calls from the phone (needs step 7).
- Opening the app's `.aseprite` files in real Aseprite (step 2).
- Touch, pen and palm behaviour on the actual Pixel and tablet.

## 💰 Cost check

Nothing here costs money: GitHub Actions on a public repo, Google Cloud
without billing, the free Drive API quota, fine-grained GitHub tokens, rclone.
