# Pop!_OS: open and save the synced files in Aseprite

The app syncs `.aseprite` files to **Pixel Projects/projects** on your Kralnu
Games Drive. On the laptop you have two ways to reach them:

| | rclone (recommended) | GNOME Online Accounts |
|---|---|---|
| Open files in Aseprite | ✅ | ✅ |
| Save over a sprite → shows up on phone/tablet | ✅ | ⚠️ may not (GNOME uses its own Google app) |
| New sprites saved on the laptop → show up on phone/tablet | ✅ | ❌ invisible to the app |
| Setup | 10 minutes, terminal | 2 minutes, Settings |

Why: the app uses Google's narrow **drive.file** permission, so it only sees
files created by *its own* Google Cloud project. rclone set up with that
project's **Desktop client** counts as the same app. GNOME doesn't.

---

## Option A: rclone (recommended)

You need the **Desktop client ID and secret** from
[GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md) step 6, and the phone should
have synced at least once (so the folders exist).

### 1. Install

```bash
sudo apt install fuse3
sudo -v ; curl https://rclone.org/install.sh | sudo bash   # latest rclone (the apt one is old)
rclone version
```

### 2. Configure (uses your own Google project, narrow scope)

```bash
rclone config
```
Answer:

| Prompt | Answer |
|---|---|
| `n/s/q>` | `n` (new remote) |
| `name>` | `kralnu` |
| `Storage>` | `drive` (type the word) |
| `client_id>` | the **Desktop** client ID |
| `client_secret>` | the **Desktop** client secret |
| `scope>` | choose **`drive.file`** ("Access to files created by rclone only") |
| `service_account_file>` | leave empty |
| `Edit advanced config?` | `n` |
| `Use web browser to automatically authenticate?` | `y`, then sign in with the **Kralnu Games** account and allow |
| `Configure this as a Shared Drive?` | `n` |
| `Keep this "kralnu" remote?` | `y`, then `q` to quit |

> 🔒 The secret and sign-in token are saved in `~/.config/rclone/rclone.conf`.
> That file is private to your user. Never copy it into a repo or Drive.

Check it can see the app's folders:
```bash
rclone lsd kralnu:
rclone ls "kralnu:Pixel Projects/projects"
```

### 3. Mount it as a folder (auto-start at login)

```bash
mkdir -p ~/KralnuDrive ~/.config/systemd/user
cat > ~/.config/systemd/user/rclone-kralnu.service <<'EOF'
[Unit]
Description=Kralnu Games Google Drive (rclone)
After=network-online.target

[Service]
Type=notify
ExecStart=/usr/bin/rclone mount kralnu: %h/KralnuDrive --vfs-cache-mode full --vfs-cache-max-age 24h --dir-cache-time 30s --poll-interval 15s
ExecStop=/bin/fusermount3 -u %h/KralnuDrive
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now rclone-kralnu
ls ~/KralnuDrive
```

(If `rclone` was installed somewhere else, use the path from `which rclone` in
`ExecStart`.)

`--vfs-cache-mode full` matters: it lets Aseprite save normally, and rclone
uploads the file a few seconds after you save.

### 4. Use it in Aseprite

- **Open:** File → Open → `~/KralnuDrive/Pixel Projects/projects/…`
  (tip: add it to Aseprite's / Files' bookmarks).
- **Save:** just Ctrl+S. The phone/tablet pick it up on their next sync (on
  launch, resume, returning to the home screen, or Sync now).
- **New sprites:** save them into the same `projects` folder.
- **Game exports:** you can export sheets into `~/KralnuDrive/Game Assets/`.

If the phone and laptop both change the same sprite before syncing, the app
keeps both: you'll see `name (phone conflict).aseprite` next to the original.
Nothing is overwritten.

### 5. Palettes from the Palette Lab

Palettes you make in the app's **Palette Lab** are saved as GIMP `.gpl` files
in `~/KralnuDrive/Pixel Projects/palettes/`, which Aseprite opens and saves
directly.

- **Use one in Aseprite:** in the palette bar, open the palette options menu →
  **Load Palette** → pick the `.gpl` from that folder.
- **Send one to the phone/tablet:** palette options → **Save Palette**, save
  it into the same folder as a `.gpl` file. It shows up in the Palette Lab and
  in every sprite's **Palette → Palettes → My palettes** on the next sync.
- **Edits travel both ways.** Saving over a palette in Aseprite updates it on
  the devices, and edits in the app update the file. If both change before a
  sync, the app keeps both (`name (tablet conflict).gpl`). Deleting a palette
  in the app moves its file to Drive's trash (recoverable for 30 days).
- **Optional shortcut to Aseprite's presets list:** link the folder into
  Aseprite's own palettes folder, then restart Aseprite:

  ```bash
  mkdir -p ~/.config/aseprite/palettes
  ln -s ~/KralnuDrive/"Pixel Projects"/palettes ~/.config/aseprite/palettes/kralnu
  ```

  If your Aseprite version doesn't list palettes from that linked folder under
  **Presets**, just keep using Load Palette / Save Palette as above.

### Useful commands

```bash
systemctl --user status rclone-kralnu      # is it running?
systemctl --user restart rclone-kralnu     # after network trouble
journalctl --user -u rclone-kralnu -n 50   # recent log
```

---

## Option B: GNOME Online Accounts (quick, read-mostly)

1. **Settings → Online Accounts → Google**, sign in with the Kralnu Games
   account, keep **Files** switched on.
2. In **Files**, the account appears in the sidebar. Browse to
   `Pixel Projects/projects`.
3. You can open sprites in Aseprite from there (Files may copy them locally
   first).

Limits: GNOME uses its own Google app, so new files it creates are invisible
to Kralnu Pixel Labs, and saving over a sprite may not reach the phone. Use
it for looking and copying; use rclone for saving.

---

## Fallback: no Drive at all

Use **Send to PC** over Bluetooth ([BLUETOOTH_POPOS.md](BLUETOOTH_POPOS.md)).
