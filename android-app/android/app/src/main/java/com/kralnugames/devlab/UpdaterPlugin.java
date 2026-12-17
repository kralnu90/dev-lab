package com.kralnugames.devlab;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * The app updates itself (shared/lab.js → KDL.forceUpdate): download the new APK from the GitHub release into the
 * app's own cache, check it against GitHub's SHA-256 fingerprint for it, then open Android's installer, which asks
 * "Do you want to install an update to this app?". Android only installs it if it is signed with the same key.
 * The downloaded file lives in cache/updates/ and is removed the next time the app starts, so nothing piles up in
 * Downloads. Only github.com release files are accepted.
 */
@CapacitorPlugin(name = "KdlUpdater")
public class UpdaterPlugin extends Plugin {

    private static final String DIR = "updates";
    private volatile boolean busy = false;

    @Override
    public void load() {
        // The update installed (or was abandoned) last time: tidy away the downloaded APK.
        deleteDir(new File(getContext().getCacheDir(), DIR));
    }

    /** { allowed }: may this app open the installer? (Android asks once: "Install unknown apps" for Kralnu Dev Lab.) */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", allowed());
        call.resolve(r);
    }

    /** Opens the "Install unknown apps" switch for this app; resolves { allowed } when the person comes back. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { canInstall(call); return; }
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        startActivityForResult(call, i, "settingsReturned");
    }

    @ActivityCallback
    private void settingsReturned(PluginCall call, ActivityResult result) {
        if (call == null) return;
        canInstall(call);
    }

    /**
     * { url, sha256, size }: download, check, open the installer. Sends "progress" events { stage, pct }.
     * Resolves { opened: true } once the installer is showing.
     */
    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url", "");
        String sha = call.getString("sha256", "");
        long size = call.getLong("size", 0L);
        if (!url.startsWith("https://github.com/") || !url.toLowerCase(Locale.ROOT).endsWith(".apk")) { call.reject("Not a Dev Lab release file"); return; }
        if (busy) { call.reject("An update is already downloading"); return; }
        if (!allowed()) { call.reject("not-allowed", "NOT_ALLOWED"); return; }
        busy = true;
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), DIR);
                deleteDir(dir);
                if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not make room for the download");
                File apk = new File(dir, "kralnu-dev-lab-update.apk");
                String got = download(url, apk, size);
                if (sha != null && sha.length() == 64 && !sha.equalsIgnoreCase(got)) {
                    apk.delete();
                    throw new IOException("The downloaded file didn't match GitHub's fingerprint for it, so it wasn't installed");
                }
                progress("install", 100);
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().runOnUiThread(() -> {
                    try {
                        getContext().startActivity(i);
                        JSObject r = new JSObject();
                        r.put("opened", true);
                        r.put("checked", sha != null && sha.length() == 64);
                        call.resolve(r);
                    } catch (Exception e) {
                        call.reject("Android's installer didn't open: " + e.getMessage());
                    } finally {
                        busy = false;
                    }
                });
            } catch (Exception e) {
                busy = false;
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        }).start();
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    /** Downloads to `dest`, following GitHub's redirect to its file storage; returns the SHA-256 (hex). */
    private String download(String url, File dest, long expected) throws Exception {
        HttpURLConnection c = null;
        for (int hop = 0; hop < 5; hop++) {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "KralnuDevLab-Android");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String next = c.getHeaderField("Location");
                c.disconnect();
                if (next == null || !next.startsWith("https://")) throw new IOException("Bad redirect from GitHub");
                url = next;
                continue;
            }
            if (code != 200) { c.disconnect(); throw new IOException("GitHub answered " + code); }
            break;
        }
        if (c == null) throw new IOException("Too many redirects");
        long total = c.getContentLengthLong() > 0 ? c.getContentLengthLong() : expected;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long done = 0;
        int last = -1;
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                md.update(buf, 0, n);
                done += n;
                int pct = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
                if (pct != last) { last = pct; progress("download", pct); }
            }
        } finally {
            c.disconnect();
        }
        if (expected > 0 && done != expected) throw new IOException("The download stopped early (" + done + " of " + expected + " bytes)");
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
        return hex.toString();
    }

    private void progress(String stage, int pct) {
        JSObject e = new JSObject();
        e.put("stage", stage);
        e.put("pct", pct);
        notifyListeners("progress", e);
    }

    private static void deleteDir(File d) {
        File[] files = d.listFiles();
        if (files != null) for (File f : files) { if (f.isDirectory()) deleteDir(f); else f.delete(); }
        d.delete();
    }
}
