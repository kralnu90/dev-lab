# GitHub publishing: create the token

Publish pushes finished sprites to **kralnu90/kralnu-originals** using a
**fine-grained personal access token** that can only touch that one repo.
This works fine from Chrome on your phone. No laptop needed.

> 💰 Free. Fine-grained tokens cost nothing.
>
> 🔒 The token is a password for that repo. Only ever paste it into the app's
> GitHub settings (it's stored encrypted in the Android Keystore). Never put
> it in the repo, Google Drive, a chat or a note.

## 1. Create the token

1. Open **github.com/settings/personal-access-tokens/new** (or: your avatar →
   **Settings → Developer settings → Personal access tokens → Fine-grained
   tokens → Generate new token**). In the app, **Settings → GitHub publishing →
   Create a token on GitHub** opens the same page.
2. **Token name:** `Kralnu Pixel Labs – phone` (use a separate token per device,
   e.g. `… – tablet`, so you can revoke one without the other).
3. **Expiration:** pick **90 days** or a custom date up to a year. The app warns
   you 14 days before it runs out.
4. **Resource owner:** your account (`kralnu90`).
5. **Repository access:** **Only select repositories** → choose
   **kralnu-originals**. Nothing else.
6. **Permissions → Repository permissions → Contents → Read and write.**
   (GitHub adds **Metadata: Read-only** automatically. Leave every other
   permission at "No access".)
7. Click **Generate token** and **copy** it (starts with `github_pat_`). GitHub
   only shows it once.

## 2. Put it in the app

1. In the app: **Settings → GitHub publishing** (or Sprite menu → Publish the
   first time).
2. Check **Repository** says `kralnu90/kralnu-originals`. Leave **Branch** empty
   to use the repo's default branch.
3. Paste the token into **Token** and tap **Save & check**. The app checks access
   and shows "Connected to kralnu90/kralnu-originals (private)".
4. Clear your clipboard (Android: open the clipboard in Gboard and delete the
   entry).

The expiry date is filled in automatically from GitHub. If it shows "expiry
unknown", type the date in the **Token expiry date** box.

## 3. Publish

Sprite menu (⋮) → **Publish**:

1. Pick the folder (e.g. `sprites/characters`). It's remembered per sprite.
2. Pick what to send: sprite sheet + JSON, PNG, GIF, and optionally the
   `.aseprite` source.
3. **Check what will change** shows each file as NEW, CHANGED or same.
4. Edit the commit message if you like, then **Publish N files as one commit**.

Offline? The app offers **Queue publish** and sends it automatically when
you're back online.

## Renewing or revoking

- **Renew:** create a new token (steps above), paste it in the app. Then delete
  the old one on GitHub.
- **Lost phone:** github.com → Settings → Developer settings → Fine-grained
  tokens → the phone's token → **Delete**. Nothing else is exposed: the token
  only reaches kralnu-originals.

## Testing publishing (do once)

1. Publish a sprite (sheet + JSON + PNG) to a test folder, e.g. `test/`.
2. On GitHub, check the repo: one new commit containing those 3 files.
3. In the app, change one pixel in **frame 2** (not frame 1), publish again.
4. On GitHub: one more commit containing **only** `…-sheet.png` (frame 1's
   PNG and the JSON didn't change, so they're skipped).
5. Delete the `test/` folder on GitHub afterwards if you like.

(The same scenario runs automatically in `tests/github.test.ts`.)
