package org.spliceproject.nicprint;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class MainActivity extends Activity {
    private static final String APP_ORIGIN = "https://nicprint.local";
    private static final int FILE_CHOOSER_REQ = 1001;

    private FrameLayout rootContainer;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private final ExecutorService bgPool = Executors.newCachedThreadPool();

    private static final Map<String, String[]> OUI_MAP = new HashMap<>();
    static {
        OUI_MAP.put("DC:A6:32", new String[]{"Raspberry Pi Trading", "BCM", "BRCM4345C0", "Wi-Fi 5"});
        OUI_MAP.put("E4:5F:01", new String[]{"Raspberry Pi Trading", "BCM", "BRCM4345C0", "Wi-Fi 5"});
        OUI_MAP.put("B8:27:EB", new String[]{"Raspberry Pi Foundation", "BCM", "BRCM4345C0", "Wi-Fi 5"});
        OUI_MAP.put("00:C0:CA", new String[]{"Alfa Network", "MTK", "MT7612U", "Wi-Fi 5"});
        OUI_MAP.put("F4:8C:50", new String[]{"Intel Corporate", "Intel", "AC8265", "Wi-Fi 5"});
        OUI_MAP.put("88:B1:11", new String[]{"Intel Corporate", "Intel", "AX201", "Wi-Fi 6"});
        OUI_MAP.put("DC:FB:48", new String[]{"Intel Corporate", "Intel", "AX210", "Wi-Fi 6"});
        OUI_MAP.put("A4:83:E7", new String[]{"Apple, Inc.", "BCM", "BCM4364", "Wi-Fi 5"});
        OUI_MAP.put("5C:E9:1E", new String[]{"Apple, Inc.", "BCM", "BCM4364", "Wi-Fi 5"});
        OUI_MAP.put("F0:18:98", new String[]{"Apple, Inc.", "BCM", "BCM4360", "Wi-Fi 5"});
        OUI_MAP.put("3C:22:FB", new String[]{"Apple, Inc.", "BCM", "BCM4364", "Wi-Fi 5"});
        OUI_MAP.put("88:C9:E8", new String[]{"Motorola Mobility", "MTK", "MT6765", "Wi-Fi 5"});
        OUI_MAP.put("E8:48:B8", new String[]{"TP-Link Systems", "RTL", "RTL8821AU", "Wi-Fi 5"});
        OUI_MAP.put("70:4F:57", new String[]{"TP-Link Technologies", "RTL", "RTL8821AU", "Wi-Fi 5"});
        OUI_MAP.put("B0:4E:26", new String[]{"TP-Link Technologies", "QCM", "QCA9377", "Wi-Fi 5"});
        OUI_MAP.put("B0:BE:76", new String[]{"TP-Link Technologies", "QCM", "QCA9984", "Wi-Fi 5"});
        OUI_MAP.put("14:DD:A9", new String[]{"ASUSTek Computer", "Intel", "AC9560", "Wi-Fi 5"});
        OUI_MAP.put("3C:8D:20", new String[]{"Google, Inc.", "BCM", "BRCM4345C0", "Wi-Fi 5"});
        OUI_MAP.put("20:DF:B9", new String[]{"Google, Inc.", "QCM", "QCA6174", "Wi-Fi 5"});
        OUI_MAP.put("74:24:9F", new String[]{"TIBRO Corp (Router)", "QCM", "IPQ4019", "Wi-Fi 5"});
        OUI_MAP.put("10:5A:F7", new String[]{"Netgear", "QCM", "QCA9984", "Wi-Fi 5"});
        OUI_MAP.put("9C:3D:CF", new String[]{"Netgear", "QCM", "IPQ4019", "Wi-Fi 5"});
        OUI_MAP.put("74:24:9F", new String[]{"TIBRO Corp (Router)", "QCM", "IPQ4019", "Wi-Fi 5"});
        OUI_MAP.put("70:77:81", new String[]{"Hon Hai / Foxconn OEM", "MTK", "MT7921", "Wi-Fi 6"});
        OUI_MAP.put("5C:9B:A6", new String[]{"Connected Smart Device", "BCM", "BCM4356", "Wi-Fi 5"});
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(0xFF090D16);

        // Apply system bar & notch/cutout insets cleanly so Android 15 edge-to-edge never overlaps the header or nav
        rootContainer.setOnApplyWindowInsetsListener((v, windowInsets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets insets = windowInsets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                );
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            } else {
                v.setPadding(
                        windowInsets.getSystemWindowInsetLeft(),
                        windowInsets.getSystemWindowInsetTop(),
                        windowInsets.getSystemWindowInsetRight(),
                        windowInsets.getSystemWindowInsetBottom()
                );
                return windowInsets.consumeSystemWindowInsets();
            }
        });

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF090D16);
        rootContainer.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(rootContainer);

        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ctrl = getWindow().getInsetsController();
            if (ctrl != null) {
                ctrl.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setBuiltInZoomControls(false);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (url != null && "nicprint.local".equals(url.getHost())) {
                    String path = url.getPath();
                    if (path == null || path.equals("/") || path.isEmpty()) {
                        path = "/index.html";
                    }
                    String assetPath = "public" + path;
                    try {
                        InputStream is = getAssets().open(assetPath);
                        String mime = guessMime(assetPath);
                        String enc = mime.startsWith("image/") && !mime.endsWith("xml") ? null : "UTF-8";
                        return new WebResourceResponse(mime, enc, is);
                    } catch (Exception e) {
                        byte[] notFound = "Not Found".getBytes();
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(notFound));
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.loadUrl(APP_ORIGIN + "/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        bgPool.shutdownNow();
        if (webView != null) webView.destroy();
        super.onDestroy();
    }

    private String guessMime(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    private String getDeviceWifiIpv4() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return null;
            String fallback = null;
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName().toLowerCase(Locale.US);
                for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                    if (addr instanceof Inet4Address && addr.isSiteLocalAddress()) {
                        String host = addr.getHostAddress();
                        if (name.startsWith("wlan") || name.startsWith("ap")) {
                            return host;
                        }
                        if (fallback == null) fallback = host;
                    }
                }
            }
            return fallback;
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, String> readProcArp() {
        Map<String, String> map = new HashMap<>();
        try (BufferedReader br = new BufferedReader(new FileReader("/proc/net/arp"))) {
            String line;
            br.readLine();
            while ((line = br.readLine()) != null) {
                String[] parts = line.trim().split("\\s+");
                if (parts.length >= 4) {
                    String ip = parts[0];
                    String mac = parts[3].toUpperCase(Locale.US);
                    if (!"00:00:00:00:00:00".equals(mac) && mac.length() == 17) {
                        map.put(ip, mac);
                    }
                }
            }
        } catch (Exception ignored) {}
        return map;
    }

    private Map<String, JSONObject> fetchPeerLanScan(String hostIp) {
        Map<String, JSONObject> map = new HashMap<>();
        try {
            URL url = new URL("http://" + hostIp + ":8765/api/lan-scan?sweep=1");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(1500);
            conn.setReadTimeout(5000);
            if (conn.getResponseCode() == 200) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                    String ln;
                    while ((ln = br.readLine()) != null) sb.append(ln);
                }
                JSONObject obj = new JSONObject(sb.toString());
                JSONArray devs = obj.optJSONArray("devices");
                if (devs != null) {
                    for (int i = 0; i < devs.length(); i++) {
                        JSONObject d = devs.getJSONObject(i);
                        map.put(d.getString("ip"), d);
                    }
                }
            }
            conn.disconnect();
        } catch (Exception ignored) {}
        return map;
    }

    private boolean isRandomizedMac(String mac) {
        try {
            int firstOctet = Integer.parseInt(mac.substring(0, 2), 16);
            return (firstOctet & 0x02) != 0;
        } catch (Exception e) {
            return false;
        }
    }

    private class AndroidBridge {
        @JavascriptInterface
        public void startLanScan() {
            bgPool.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    String localIp = getDeviceWifiIpv4();
                    if (localIp == null) {
                        out.put("ok", false);
                        out.put("error", "No active Wi-Fi IPv4 interface detected. Connect to a Wi-Fi network.");
                        dispatchJs("window.__onAndroidLanScan", out.toString());
                        return;
                    }
                    String[] octets = localIp.split("\\.");
                    String prefix = octets[0] + "." + octets[1] + "." + octets[2] + ".";

                    ExecutorService scanPool = Executors.newFixedThreadPool(48);
                    final int[] probePorts = new int[]{80, 443, 53, 22, 8080, 5353, 8765, 62078};
                    List<Future<JSONObject>> futures = new ArrayList<>();

                    for (int i = 1; i <= 254; i++) {
                        final String targetIp = prefix + i;
                        futures.add(scanPool.submit(new Callable<JSONObject>() {
                            @Override
                            public JSONObject call() {
                                boolean isSelf = targetIp.equals(localIp);
                                boolean reachable = isSelf;
                                double rttMs = isSelf ? 0.2 : -1;
                                JSONArray openPorts = new JSONArray();
                                boolean has8765 = false;
                                long t0 = System.nanoTime();
                                if (!isSelf) {
                                    try {
                                        InetAddress ina = InetAddress.getByName(targetIp);
                                        if (ina.isReachable(160)) {
                                            reachable = true;
                                            rttMs = (System.nanoTime() - t0) / 1e6;
                                        }
                                    } catch (Exception ignored) {}
                                    for (int port : probePorts) {
                                        try (Socket sock = new Socket()) {
                                            long pt0 = System.nanoTime();
                                            sock.connect(new InetSocketAddress(targetIp, port), 85);
                                            double ptRtt = (System.nanoTime() - pt0) / 1e6;
                                            if (rttMs < 0 || ptRtt < rttMs) rttMs = ptRtt;
                                            reachable = true;
                                            openPorts.put(port);
                                            if (port == 8765) has8765 = true;
                                        } catch (Exception ignored) {}
                                    }
                                }
                                if (!reachable) return null;
                                JSONObject dev = new JSONObject();
                                try {
                                    dev.put("ip", targetIp);
                                    dev.put("isSelf", isSelf);
                                    dev.put("isGateway", targetIp.endsWith(".1"));
                                    dev.put("rttMs", rttMs >= 0 ? Math.round(rttMs * 10.0) / 10.0 : JSONObject.NULL);
                                    dev.put("openPorts", openPorts);
                                    dev.put("_has8765", has8765);
                                } catch (Exception ignored) {}
                                return dev;
                            }
                        }));
                    }

                    List<JSONObject> found = new ArrayList<>();
                    String peerApiIp = null;
                    for (Future<JSONObject> f : futures) {
                        try {
                            JSONObject d = f.get();
                            if (d != null) {
                                if (d.optBoolean("_has8765") && peerApiIp == null) {
                                    peerApiIp = d.getString("ip");
                                }
                                d.remove("_has8765");
                                found.add(d);
                            }
                        } catch (Exception ignored) {}
                    }
                    scanPool.shutdownNow();

                    Map<String, String> arpMap = readProcArp();
                    Map<String, JSONObject> peerEnrich = peerApiIp != null ? fetchPeerLanScan(peerApiIp) : Collections.emptyMap();

                    // Also include any ARP hosts discovered by peer server even if silent to TCP/ICMP
                    Map<String, JSONObject> byIp = new HashMap<>();
                    for (JSONObject dev : found) {
                        byIp.put(dev.getString("ip"), dev);
                    }
                    for (Map.Entry<String, JSONObject> entry : peerEnrich.entrySet()) {
                        if (!byIp.containsKey(entry.getKey())) {
                            JSONObject pd = entry.getValue();
                            JSONObject extra = new JSONObject();
                            extra.put("ip", entry.getKey());
                            extra.put("isSelf", entry.getKey().equals(localIp));
                            extra.put("isGateway", pd.optBoolean("isGateway"));
                            extra.put("rttMs", JSONObject.NULL);
                            extra.put("openPorts", new JSONArray());
                            found.add(extra);
                        }
                    }

                    found.sort((a, b) -> {
                        boolean ag = a.optBoolean("isGateway"), bg = b.optBoolean("isGateway");
                        if (ag != bg) return ag ? -1 : 1;
                        boolean as = a.optBoolean("isSelf"), bs = b.optBoolean("isSelf");
                        if (as != bs) return as ? -1 : 1;
                        try {
                            int ai = Integer.parseInt(a.getString("ip").split("\\.")[3]);
                            int bi = Integer.parseInt(b.getString("ip").split("\\.")[3]);
                            return Integer.compare(ai, bi);
                        } catch (Exception e) {
                            return 0;
                        }
                    });

                    JSONArray devArr = new JSONArray();
                    for (JSONObject dev : found) {
                        String ip = dev.getString("ip");
                        JSONObject peerDev = peerEnrich.get(ip);
                        String mac = arpMap.getOrDefault(ip, peerDev != null ? peerDev.optString("mac", "") : "");
                        dev.put("mac", mac);
                        boolean rand = !mac.isEmpty() && isRandomizedMac(mac);
                        dev.put("isRandomizedMac", rand);
                        String oui = mac.length() >= 8 ? mac.substring(0, 8) : (peerDev != null ? peerDev.optString("oui", "") : "");
                        dev.put("oui", oui);
                        if (peerDev != null && peerDev.has("vendor")) {
                            dev.put("vendor", peerDev.optString("vendor"));
                            if (!peerDev.isNull("likelyMfr")) dev.put("likelyMfr", peerDev.optString("likelyMfr"));
                            if (!peerDev.isNull("suggestedChip")) dev.put("suggestedChip", peerDev.optString("suggestedChip"));
                            if (!peerDev.isNull("standard")) dev.put("standard", peerDev.optString("standard"));
                            dev.put("ouiMapped", peerDev.optBoolean("ouiMapped", false));
                        } else if (!oui.isEmpty() && OUI_MAP.containsKey(oui)) {
                            String[] info = OUI_MAP.get(oui);
                            dev.put("vendor", info[0]);
                            dev.put("likelyMfr", info[1]);
                            dev.put("suggestedChip", info[2]);
                            dev.put("standard", info[3]);
                            dev.put("ouiMapped", true);
                        } else if (rand) {
                            dev.put("vendor", "Randomized / LAA MAC");
                            dev.put("ouiMapped", false);
                        } else if (!mac.isEmpty()) {
                            dev.put("vendor", "OUI " + oui);
                            dev.put("ouiMapped", false);
                        } else {
                            dev.put("vendor", dev.optBoolean("isGateway") ? "LAN Gateway" : "Wi-Fi Host");
                            dev.put("ouiMapped", false);
                        }
                        devArr.put(dev);
                    }

                    out.put("ok", true);
                    out.put("localIp", localIp);
                    out.put("subnet", prefix + "0/24");
                    out.put("arpBridgeUsed", !peerEnrich.isEmpty());
                    out.put("devices", devArr);
                } catch (Exception e) {
                    try {
                        out.put("ok", false);
                        out.put("error", e.getMessage());
                    } catch (Exception ignored) {}
                }
                dispatchJs("window.__onAndroidLanScan", out.toString());
            });
        }

        @JavascriptInterface
        public void startLanProbe(final String ip, final String mac, final int p, final int s) {
            bgPool.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    InetAddress addr = InetAddress.getByName(ip);
                    if (!(addr.isSiteLocalAddress() || addr.isLinkLocalAddress() || addr.isLoopbackAddress())) {
                        out.put("ok", false);
                        out.put("error", "Only local/private LAN IPv4 addresses are allowed.");
                        dispatchJs("window.__onAndroidLanProbe", out.toString());
                        return;
                    }
                    int tx = 10;
                    int rx = 0;
                    double rttSum = 0.0;
                    int[] fallbackPorts = new int[]{80, 443, 22, 53, 8080, 8765, 62078};
                    int openPort = -1;
                    for (int port : fallbackPorts) {
                        try (Socket sock = new Socket()) {
                            sock.connect(new InetSocketAddress(ip, port), 100);
                            openPort = port;
                            break;
                        } catch (Exception ignored) {}
                    }
                    for (int i = 0; i < tx; i++) {
                        long t0 = System.nanoTime();
                        boolean hit = false;
                        try {
                            if (addr.isReachable(240)) {
                                hit = true;
                            } else if (openPort > 0) {
                                try (Socket sock = new Socket()) {
                                    sock.connect(new InetSocketAddress(ip, openPort), 160);
                                    hit = true;
                                }
                            }
                        } catch (Exception ignored) {}
                        if (hit) {
                            rx++;
                            rttSum += (System.nanoTime() - t0) / 1e6;
                        }
                        try { Thread.sleep(35); } catch (InterruptedException ignored) {}
                    }
                    JSONObject stats = new JSONObject();
                    stats.put("reachable", rx > 0);
                    stats.put("tx", tx);
                    stats.put("rx", rx);
                    stats.put("lossPct", Math.round(((tx - rx) * 100.0 / tx) * 10.0) / 10.0);
                    if (rx > 0) {
                        stats.put("avgRttMs", Math.round((rttSum / rx) * 10.0) / 10.0);
                    } else {
                        stats.put("avgRttMs", JSONObject.NULL);
                    }
                    stats.put("method", openPort > 0 ? "android_icmp_tcp" : "android_icmp");
                    out.put("ok", true);
                    out.put("ip", ip);
                    out.put("mac", mac == null ? "" : mac);
                    out.put("lanStats", stats);
                } catch (Exception e) {
                    try {
                        out.put("ok", false);
                        out.put("error", e.getMessage());
                    } catch (Exception ignored) {}
                }
                dispatchJs("window.__onAndroidLanProbe", out.toString());
            });
        }

        @JavascriptInterface
        public void saveExportFile(final String filename, final String base64Content) {
            try {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getFilesDir();
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, filename);
                byte[] bytes = Base64.decode(base64Content, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Saved: " + outFile.getAbsolutePath(), Toast.LENGTH_LONG).show()
                );
            } catch (Exception e) {
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Export failed: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
            }
        }
    }

    private void dispatchJs(final String fnName, final String jsonPayload) {
        final String js = fnName + "(" + JSONObject.quote(jsonPayload) + ");";
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }
}
