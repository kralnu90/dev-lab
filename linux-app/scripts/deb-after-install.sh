#!/bin/bash
# Kralnu Dev Lab .deb: runs after installing (electron-builder's own steps, with the AppArmor profile pointing at
# the real Electron binary, kralnu-dev-lab.bin, because kralnu-dev-lab is the small launcher in front of it).
APP_DIR='/opt/Kralnu Dev Lab'

if type update-alternatives >/dev/null 2>&1; then
    if [ -L '/usr/bin/kralnu-dev-lab' -a -e '/usr/bin/kralnu-dev-lab' -a "`readlink '/usr/bin/kralnu-dev-lab'`" != '/etc/alternatives/kralnu-dev-lab' ]; then
        rm -f '/usr/bin/kralnu-dev-lab'
    fi
    update-alternatives --install '/usr/bin/kralnu-dev-lab' 'kralnu-dev-lab' "$APP_DIR/kralnu-dev-lab" 100 || ln -sf "$APP_DIR/kralnu-dev-lab" '/usr/bin/kralnu-dev-lab'
else
    ln -sf "$APP_DIR/kralnu-dev-lab" '/usr/bin/kralnu-dev-lab'
fi

# Systems with no user namespaces at all get the setuid sandbox helper.
if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    chmod 4755 "$APP_DIR/chrome-sandbox" || true
else
    chmod 0755 "$APP_DIR/chrome-sandbox" || true
fi

if hash update-mime-database 2>/dev/null; then update-mime-database /usr/share/mime || true; fi
if hash update-desktop-database 2>/dev/null; then update-desktop-database /usr/share/applications || true; fi

# Ubuntu 24.04+ (and Pop!_OS 24.04): allow the app's own sandbox to use user namespaces.
PROFILE=/etc/apparmor.d/kralnu-dev-lab
if [ -d /etc/apparmor.d ] && hash apparmor_parser 2>/dev/null; then
  TMP=$(mktemp)
  cat > "$TMP" <<'PROFILE_END'
# Kralnu Dev Lab: lets Chromium's sandbox create user namespaces (Ubuntu 24.04+ restricts them).
abi <abi/4.0>,
include <tunables/global>

profile kralnu-dev-lab "/opt/Kralnu Dev Lab/kralnu-dev-lab.bin" flags=(unconfined) {
  userns,

  include if exists <local/kralnu-dev-lab>
}
PROFILE_END
  if apparmor_parser --skip-kernel-load --debug "$TMP" > /dev/null 2>&1; then
    cp -f "$TMP" "$PROFILE"
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; }; then
      apparmor_parser --replace --write-cache --skip-read-cache "$PROFILE" || true
    fi
  else
    echo "Kralnu Dev Lab: this AppArmor can't read the profile (older system) - not needed there."
  fi
  rm -f "$TMP"
fi
