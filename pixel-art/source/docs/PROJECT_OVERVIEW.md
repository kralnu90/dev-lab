# Kralnu Pixel Labs – project overview

_This was the README while the app was being built. The front page is now
[README.md](../README.md)._

A personal, touch-first pixel-art editor for Android phones and tablets, by
Kralnu Games. It exports real `.aseprite` files, so sprites open directly in
Aseprite on the laptop, plus PNG, GIF and game-ready sprite sheets.

Inspired by the familiar pixel-editor workflow. All code, icons and artwork
here are original. It is not affiliated with Aseprite or Igara Studio.

- **👉 Setup to-do list:** [docs/SETUP_CHECKLIST.md](SETUP_CHECKLIST.md)
- **Install / build:** [docs/BUILD_AND_INSTALL.md](BUILD_AND_INSTALL.md)
- **Google Drive:** [docs/GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md) · laptop: [docs/POPOS_DRIVE.md](POPOS_DRIVE.md)
- **GitHub publishing:** [docs/GITHUB_TOKEN.md](GITHUB_TOKEN.md)
- **Bluetooth fallback:** [docs/BLUETOOTH_POPOS.md](BLUETOOTH_POPOS.md)
- **Plan and decisions:** [docs/ROADMAP.md](ROADMAP.md)
- **Testing (incl. checking files in Aseprite):** [docs/TESTING.md](TESTING.md)
- **Using sprites in web games:** [docs/GAME_ASSETS.md](GAME_ASSETS.md)
- **Handover notes:** [NOTES.md](../NOTES.md)

## Security

This repo is public. It must never contain client secrets, tokens, keystores,
passwords or personal details. `.gitignore` blocks the usual files, and CI runs
`scripts/check-secrets.sh` before every build. Signing keys live in encrypted
GitHub Actions secrets; tokens live in Android's encrypted storage on
the device only.

## Development

```bash
npm ci
npm run dev        # open the printed URL; works with mouse or touch
npm test
```

Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.
