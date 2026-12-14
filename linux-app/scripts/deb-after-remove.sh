#!/bin/bash
# Kralnu Dev Lab .deb: tidy up after removing, and only then. dpkg also runs this script during an upgrade
# ($1 = "upgrade"), when the new version is about to set the same things up again: leave them alone then, so an
# update never leaves the app without its launcher link or its sandbox permission, even for a moment.
case "$1" in
  remove|purge) ;;
  *) exit 0 ;;
esac
if type update-alternatives >/dev/null 2>&1; then update-alternatives --remove 'kralnu-dev-lab' '/opt/Kralnu Dev Lab/kralnu-dev-lab' || true; else rm -f '/usr/bin/kralnu-dev-lab'; fi
if [ -f /etc/apparmor.d/kralnu-dev-lab ]; then
  if hash apparmor_parser 2>/dev/null; then apparmor_parser --remove /etc/apparmor.d/kralnu-dev-lab >/dev/null 2>&1 || true; fi
  rm -f /etc/apparmor.d/kralnu-dev-lab
fi
exit 0
