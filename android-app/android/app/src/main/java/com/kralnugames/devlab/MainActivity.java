package com.kralnugames.devlab;

import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

// ModifiedMainActivityForSocialLoginPlugin: the Google sign-in plugin refuses to ask for extra scopes (Pixel Art
// needs drive.file) unless the activity passes Google's authorisation result back to it, as below.
public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdaterPlugin.class); // the app's own updater (KDL.forceUpdate in shared/lab.js)
        super.onCreate(savedInstanceState);
        bridge.setWebViewClient(new FolderIndexClient(bridge, getAssets()));
    }

    /** Hands Google's "allow Drive access" result back to the sign-in plugin. */
    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN || requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) return;
        PluginHandle handle = getBridge().getPlugin("SocialLogin");
        if (handle == null) { Log.i("KDL Google sign-in", "SocialLogin plugin not found"); return; }
        Plugin plugin = handle.getInstance();
        if (!(plugin instanceof SocialLoginPlugin)) { Log.i("KDL Google sign-in", "SocialLogin plugin has an unexpected type"); return; }
        ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
    }

    /** Marker for the plugin: it is never called. */
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}

    /**
     * The lab is several pages (one folder per tool: pixel-art/, sound-lab/ …), not a single-page app.
     * Capacitor answers any folder-style address with the root index.html (its "html5 mode"), so opening
     * a tool showed the launcher page with broken relative links. Here a folder address is answered with
     * that folder's own index.html when it exists; everything else goes to Capacitor as usual.
     */
    static class FolderIndexClient extends BridgeWebViewClient {

        private final Bridge bridge;
        private final AssetManager assets;

        FolderIndexClient(Bridge bridge, AssetManager assets) {
            super(bridge);
            this.bridge = bridge;
            this.assets = assets;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            WebResourceResponse folderPage = folderIndex(request.getUrl());
            return folderPage != null ? folderPage : super.shouldInterceptRequest(view, request);
        }

        private WebResourceResponse folderIndex(Uri url) {
            String scheme = url.getScheme();
            String path = url.getPath();
            if (scheme == null || path == null || path.equals("/") || path.contains("..")) return null;
            if (!("https".equals(scheme) || "http".equals(scheme))) return null;
            if (url.getHost() == null || !url.getHost().equalsIgnoreCase(bridge.getHost())) return null;
            String last = url.getLastPathSegment();
            if (last != null && last.contains(".")) return null; // a file, not a folder

            String dir = path.endsWith("/") ? path : path + "/";
            String asset = "public" + dir + "index.html";
            InputStream stream;
            try {
                stream = assets.open(asset, AssetManager.ACCESS_STREAMING);
            } catch (IOException e) {
                return null; // no such folder page: let Capacitor handle it
            }

            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            if (!path.endsWith("/")) {
                // "/pixel-art" -> "/pixel-art/" so the page's relative links resolve inside its folder.
                try { stream.close(); } catch (IOException ignored) {}
                String target = dir + (url.getEncodedQuery() != null ? "?" + url.getEncodedQuery() : "")
                        + (url.getEncodedFragment() != null ? "#" + url.getEncodedFragment() : "");
                String html = "<!doctype html><meta charset=utf-8><script>location.replace(" + jsString(target) + ")</script>";
                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers,
                        new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
            }
            InputStream body = bridge.getLocalServer().getJavaScriptInjectedStream(stream);
            return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers, body);
        }

        private static String jsString(String s) {
            return "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("<", "\\u003c") + "'";
        }
    }
}
