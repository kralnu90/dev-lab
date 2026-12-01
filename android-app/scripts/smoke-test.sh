#!/usr/bin/env bash
# Run by .github/workflows/android-smoke-test.yml inside a booted emulator.
# Installs the debug APK, opens the app, saves screenshots and the WebView log to smoke/,
# and fails if the launcher didn't render (no tool tiles = scripts/styles didn't load).
set -u
mkdir -p smoke
APK=android-app/android/app/build/outputs/apk/debug/app-debug.apk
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
PID=$(adb shell pidof "$PKG" | tr -d '\r')
SOCK=$(adb shell cat /proc/net/unix | grep -o "webview_devtools_remote_[0-9]*" | head -n 1)
echo "app pid $PID, devtools socket $SOCK"
adb forward tcp:9222 "localabstract:$SOCK"
if node android-app/scripts/smoke-cdp.mjs 9222 smoke/cdp.jpg; then
  echo "SMOKE TEST PASSED"
  exit 0
fi
echo "SMOKE TEST FAILED: launcher did not render properly"
exit 1
