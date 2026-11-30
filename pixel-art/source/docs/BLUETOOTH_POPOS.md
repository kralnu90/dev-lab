# Send to PC over Bluetooth (Pop!_OS)

A fallback for when Drive isn't available. In the app, **Sprite menu (⋮) →
Send to PC** shares the sprite's `.aseprite` file through Android's share
sheet. For PNG/GIF/sprite sheets use **Export**, which uses the same share
sheet.

## One-time: pair the phone/tablet with the laptop

1. On the laptop: **Settings → Bluetooth**, switch Bluetooth **on**. Leave this
   page open: the laptop is visible to other devices while it's open.
2. On the phone: **Settings → Connected devices → Pair new device**, tap your
   laptop's name.
3. Check that both screens show the same number, and confirm on both.

## Receiving a file

1. On the laptop, open **Settings → Bluetooth** (keep it open while sending).
2. In the app: **⋮ → Send to PC** → in the share sheet pick **Bluetooth** →
   pick the laptop.
3. The laptop asks to accept the file. Click **Accept**.
4. The file lands in **~/Downloads** (Files → Downloads). Open it in Aseprite.

## If it doesn't work

- **No accept prompt / transfer fails:** Pop!_OS needs the Bluetooth file
  receiver, which is part of GNOME's sharing settings. Open
  **Settings → Sharing** (if present) and turn on **Bluetooth** / file sharing,
  or install the OBEX receiver:
  ```bash
  sudo apt install gnome-user-share obexd-client bluez-obexd
  ```
  then log out and back in.
- **Laptop not in the list:** re-open Settings → Bluetooth on the laptop so
  it's discoverable, and make sure the phone's Bluetooth is on.
- **Slow:** Bluetooth is slow (about 100–200 KB/s). Sprites are usually only a
  few KB, so this is fine; use Drive for big batches.
- **Sending back to the phone:** in Files on the laptop, right-click the file →
  **Send to… → Bluetooth** (or use Settings → Bluetooth → the phone → Send Files).
