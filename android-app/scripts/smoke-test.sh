#!/usr/bin/env bash
# Run by .github/workflows/android-smoke-test.yml inside a booted emulator.
# Installs the debug APK, opens the app, saves screenshots and the WebView log to smoke/,
# and fails if the launcher didn't render (no tool tiles = scripts/styles didn't load).
set -u
mkdir -p smoke
APK=${APK:-android-app/android/app/build/outputs/apk/test.apk}
PKG=com.kralnugames.devlab

adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 20
adb exec-out screencap -p > smoke/launch.png

# WebView console and Capacitor messages
adb logcat -d > smoke/logcat.txt
echo "===== Capacitor / WebView log ====="
grep -E "Capacitor|chromium|Console|WebView|AndroidRuntime|FATAL" smoke/logcat.txt | tail -n 200

# Look inside the WebView over DevTools (debug builds allow it): did the styles and scripts load?
# Use the socket of OUR process: other apps' WebViews have sockets too (on the Android 15 image the Google app
# often starts one at the same moment), and taking the first socket found made this test fail at random.
PID=$(adb shell pidof "$PKG" | tr -d '\r')
if [ -z "$PID" ]; then echo "SMOKE TEST FAILED: the app is not running (crashed on start?)"; exit 1; fi
SOCK="webview_devtools_remote_$PID"
for i in $(seq 1 30); do
  adb shell cat /proc/net/unix | grep -q "@$SOCK\b" && break
  sleep 1
done
echo "app pid $PID, devtools socket $SOCK (other WebView sockets: $(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | grep -v "_$PID\$" | sort -u | tr '\n' ' '))"
adb forward tcp:9222 "localabstract:$SOCK"
if node android-app/scripts/smoke-cdp.mjs 9222 smoke/cdp.jpg; then
  echo "SMOKE TEST PASSED"
  exit 0
fi
echo "SMOKE TEST FAILED: launcher did not render properly"
exit 1
