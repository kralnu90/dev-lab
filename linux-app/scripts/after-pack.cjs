// electron-builder afterPack hook: put a small launcher in front of the Electron binary.
// Chromium's sandbox needs either a setuid-root chrome-sandbox (the .deb sets that up) or unprivileged user
// namespaces. Ubuntu 24.04 and systems based on it (Pop!_OS 24.04) block those for apps such as AppImages,
// and Electron would then refuse to start. The launcher turns the sandbox off only in that case: the lab
// only ever loads its own files from inside the app, never web pages.
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'linux') return;
  const name = 'kralnu-dev-lab', dir = ctx.appOutDir;
  const bin = path.join(dir, name), real = path.join(dir, name + '.bin');
  if (!fs.existsSync(bin)) throw new Error('after-pack: no ' + bin);
  if (!fs.existsSync(real)) fs.renameSync(bin, real);
  fs.writeFileSync(bin, `#!/bin/sh
# Kralnu Dev Lab launcher (see linux-app/scripts/after-pack.cjs)
HERE="$(dirname "$(readlink -f "$0")")"
SB="$HERE/chrome-sandbox"
EXTRA=""
# The .deb's AppArmor profile (scripts/deb-after-install.sh) lets the real binary use user namespaces.
PROFILED=""
if [ "$HERE" = "/opt/Kralnu Dev Lab" ] && [ -f /etc/apparmor.d/kralnu-dev-lab ] && [ "$(cat /sys/module/apparmor/parameters/enabled 2>/dev/null)" = "Y" ]; then PROFILED=1; fi
if [ -z "$PROFILED" ] && { [ ! -u "$SB" ] || [ "$(stat -c %u "$SB" 2>/dev/null)" != "0" ]; }; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ]; then
    EXTRA="--no-sandbox"
  fi
fi
exec "$HERE/${name}.bin" $EXTRA "$@"
`);
  fs.chmodSync(bin, 0o755);
};
