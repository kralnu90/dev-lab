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

# The launcher builds one tile per tool; look for them in the accessibility tree.
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb pull /sdcard/ui.xml smoke/ui.xml >/dev/null 2>&1
echo "===== Visible text ====="
grep -o 'text="[^"]\+"' smoke/ui.xml | head -n 60

if grep -q 'text="Pixel Art' smoke/ui.xml && ! grep -q 'text="Reset all lab data"' smoke/ui.xml; then
  echo "SMOKE TEST PASSED: tool tiles shown and closed panels hidden"
  exit 0
fi
echo "SMOKE TEST FAILED: launcher did not render properly"
exit 1
