package fr.gardemanger;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Arrays;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.HashMap;
import java.util.Map;

import org.json.JSONObject;

/**
 * Garde-manger pour tablette Android fixée au mur.
 * - appView : l'appli web (GitHub Pages), plein écran.
 * - workerView : un Courses U intégré, caché derrière, que l'automatisation pilote ; il s'affiche
 *   quand il faut se connecter ou passer une vérification, ou quand on touche un lien Courses U.
 */
public class MainActivity extends Activity {
    static final String APP_URL = "https://romaindumas.github.io/garde-manger/";
    static final String APP_HOST = "romaindumas.github.io";
    private static final int REQ_FILE = 2, REQ_CAMERA = 3;

    WebView appView, workerView;
    private LinearLayout workerPanel;
    private TextView alertBar, panelTitle;
    private final Runnable retryApp = () -> appView.loadUrl(APP_URL);
    private static final String OFFLINE_HTML = "<!doctype html><meta name=viewport content='width=device-width'>"
            + "<body style='font-family:sans-serif;display:grid;place-items:center;height:90vh;margin:0;background:#f4f3ef;color:#1d2420;text-align:center'>"
            + "<div><div style='font-size:64px'>📶</div><h2>Pas de connexion Internet</h2>"
            + "<p>Connectez la tablette au Wi-Fi.<br>Garde-manger réessaie tout seul toutes les 15 secondes.</p></div></body>";
    private TextRecognizer ocr; // ML Kit, créé au premier usage
    private static final String PANEL_HINT = "Courses U — connectez-vous ou passez la vérification si besoin, puis touchez « Fermer ».";
    private FrameLayout root;
    private Automation auto;
    private volatile String appUrl = "";
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    boolean workerShown = false;
    // Panneau Courses U : « manual » (ouvert pour naviguer), « add » (ajout depuis une tuile), « login » (connexion demandée)
    private String panelMode = "manual", panelItem;
    private volatile String pendingAddItem;
    private volatile long pendingAddAt;
    private final Map<String, Integer> baseQty = new HashMap<>();
    private boolean addDetected;
    private long stateReadyAt;
    private Boolean panelStore, panelLogged; // dernier état sûr vu dans le panneau (null : pas encore lu)
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        CookieManager.getInstance().setAcceptCookie(true);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        root = new FrameLayout(this);

        // Panneau Courses U (dessous)
        workerPanel = new LinearLayout(this);
        workerPanel.setOrientation(LinearLayout.VERTICAL);
        workerPanel.setBackgroundColor(Color.WHITE);
        LinearLayout bar = new LinearLayout(this);
        bar.setBackgroundColor(Color.parseColor("#2e7d4f"));
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(12), dp(6), dp(8), dp(6));
        panelTitle = new TextView(this);
        TextView title = panelTitle;
        title.setText(PANEL_HINT);
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        bar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button close = new Button(this);
        close.setText("Fermer");
        close.setOnClickListener(v -> hideWorker());
        bar.addView(close);
        workerView = new WebView(this);
        setupWorker();
        workerPanel.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        workerPanel.addView(workerView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        // Appli (dessus)
        appView = new WebView(this);
        setupApp();

        // Bandeau d'alerte (connexion Courses U demandée…)
        alertBar = new TextView(this);
        alertBar.setBackgroundColor(Color.parseColor("#b3261e"));
        alertBar.setTextColor(Color.WHITE);
        alertBar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        alertBar.setPadding(dp(16), dp(14), dp(16), dp(14));
        alertBar.setGravity(Gravity.CENTER);
        alertBar.setVisibility(View.GONE);
        alertBar.setOnClickListener(v -> showWorker(null, "login", null));

        root.addView(workerPanel, new FrameLayout.LayoutParams(-1, -1));
        root.addView(appView, new FrameLayout.LayoutParams(-1, -1));
        root.addView(alertBar, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        // Android 15 affiche l'appli sous les barres système : on garde la place des barres
        // Android 15+ (plein écran imposé) : on décale le contenu des barres système et du clavier ; avant, la fenêtre s'en charge seule
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return android.view.WindowInsets.CONSUMED;
            });
        }
        root.setBackgroundColor(Color.parseColor("#2e7d4f"));
        setContentView(root);

        auto = new Automation(this, workerView);
        if (state != null) appView.restoreState(state);
        else appView.loadUrl(APP_URL);
        auto.start();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private static boolean isHost(Uri u, String host) {
        String h = u.getHost();
        return h != null && (h.equals(host) || h.endsWith("." + host));
    }

    private void commonSettings(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportMultipleWindows(false); // les liens « nouvel onglet » restent dans la même vue
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
    }

    private void setupApp() {
        commonSettings(appView);
        appView.addJavascriptInterface(new Bridge(), "GMAndroid");
        appView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (isHost(u, APP_HOST)) return false;
                if (isHost(u, "coursesu.com")) {
                    boolean add = pendingAddItem != null && System.currentTimeMillis() - pendingAddAt < 5000;
                    showWorker(u.toString(), add ? "add" : "manual", add ? pendingAddItem : null);
                    pendingAddItem = null;
                    return true;
                }
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean reload) { appUrl = url; }

            @Override
            public void onPageFinished(WebView v, String url) { appUrl = url; }

            /** Pas d'Internet au premier lancement : message clair et nouvel essai toutes les 15 s. */
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (!r.isForMainFrame() || !isHost(r.getUrl(), APP_HOST)) return;
                v.loadDataWithBaseURL(null, OFFLINE_HTML, "text/html", "utf-8", null);
                ui.removeCallbacks(retryApp);
                ui.postDelayed(retryApp, 15000);
            }
        });
        appView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                runOnUiThread(() -> {
                    boolean camera = Arrays.asList(req.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                    if (!camera || !isHost(req.getOrigin(), APP_HOST)) { req.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    } else {
                        pendingPermission = req;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
    }

    private void setupWorker() {
        commonSettings(workerView);
        workerView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String scheme = r.getUrl().getScheme();
                return !("https".equals(scheme) || "http".equals(scheme)); // pas d'appels vers d'autres applis
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                stateReadyAt = System.currentTimeMillis() + 2500; // laisser le panier et les boutons s'afficher
                auto.onWorkerPageFinished(url);
            }
        });
        workerView.setWebChromeClient(new WebChromeClient());
    }

    void showWorker(String url, String mode, String itemId) {
        workerShown = true;
        panelMode = mode;
        panelItem = itemId;
        baseQty.clear();
        addDetected = false;
        stateReadyAt = System.currentTimeMillis() + 3000;
        ui.removeCallbacks(watch);
        panelStore = panelLogged = null;
        panelTitle.setText(PANEL_HINT);
        ui.postDelayed(watch, 1500);
        auto.pauseForUser();
        if (url != null) workerView.loadUrl(url);
        else if (workerView.getUrl() == null || "about:blank".equals(workerView.getUrl())) workerView.loadUrl("https://www.coursesu.com/");
        hideAlert();
        workerPanel.bringToFront();
        root.requestLayout();
        root.invalidate();
    }

    void hideWorker() {
        if (!workerShown) return;
        workerShown = false;
        ui.removeCallbacks(watch);
        if ("add".equals(panelMode) && panelItem != null) {
            appView.evaluateJavascript("window.gmAndroidClosed && gmAndroidClosed(" + JSONObject.quote(panelItem) + "," + addDetected + ")", null);
        }
        panelMode = "manual";
        panelItem = null;
        appView.bringToFront();
        alertBar.bringToFront();
        root.requestLayout();
        root.invalidate();
        appView.evaluateJavascript("window.dispatchEvent(new Event('focus'))", null);
        auto.resumeFromUser();
    }

    /** Surveille le panneau : ajout fait (mode « add ») ou connexion réussie (mode « login ») → on referme. */
    private final Runnable watch = new Runnable() {
        @Override
        public void run() {
            if (!workerShown) return;
            ui.postDelayed(this, 1500);
            String script = auto.stateScript();
            if (script == null || System.currentTimeMillis() < stateReadyAt) return;
            workerView.evaluateJavascript(script, v -> {
                try {
                    Object o = new org.json.JSONTokener(v == null ? "null" : v).nextValue();
                    if (o instanceof JSONObject) onPanelState((JSONObject) o);
                } catch (Exception ignored) { }
            });
        }
    };

    private void onPanelState(JSONObject st) {
        if (!workerShown) return;
        // Bandeau du panneau : état de la connexion, mis à jour en continu
        // Certaines pages ne disent rien du magasin ou du compte : on garde alors le dernier état sûr
        if (st.optBoolean("store")) panelStore = true; else if (st.optBoolean("noStore")) panelStore = false;
        if (st.optBoolean("logged")) panelLogged = true; else if (st.optBoolean("loggedOut")) panelLogged = false;
        String info;
        if (st.optBoolean("challenge")) info = "⚠️ Vérification anti-robot : passez-la, puis touchez « Fermer ».";
        else if (Boolean.FALSE.equals(panelStore)) info = "⚠️ Aucun magasin choisi : connectez-vous et choisissez votre drive, sinon rien ne peut être ajouté au panier.";
        else if (Boolean.FALSE.equals(panelLogged)) info = "⚠️ Magasin choisi, mais vous n’êtes pas connecté : les ajouts au panier attendent votre connexion.";
        else if (panelStore == null || panelLogged == null) info = PANEL_HINT;
        else info = "✓ Connecté à Courses U, magasin choisi : l’ajout automatique au panier fonctionne.";
        panelTitle.setText(info);
        boolean ready = !st.optBoolean("challenge") && st.optBoolean("store") && st.optBoolean("logged");
        if (ready) auto.sessionOk();
        if ("login".equals(panelMode)) {
            if (ready) {
                toastInApp("Courses U : connecté, l’ajout automatique reprend");
                ui.postDelayed(this::hideWorker, 1200);
                panelMode = "manual";
            }
        } else if ("add".equals(panelMode) && !addDetected) {
            String uid = st.isNull("product") ? null : st.optString("product");
            if (uid == null || st.isNull("qty") || !st.optBoolean("canAdd")) return;
            int q = st.optInt("qty", 0);
            Integer base = baseQty.get(uid);
            if (base == null) { baseQty.put(uid, q); return; }
            if (q > base) {
                addDetected = true;
                appView.evaluateJavascript("window.gmAndroidAdded && gmAndroidAdded(" + JSONObject.quote(panelItem) + "," + q + ","
                        + JSONObject.quote(st.optString("url")) + "," + JSONObject.quote(st.optString("name")) + ")", null);
                ui.postDelayed(this::hideWorker, 1500);
            }
        }
    }

    private void ocrResult(String reqId, String text) {
        String js = "window.gmOcrResult && gmOcrResult(" + JSONObject.quote(reqId) + "," + (text == null ? "null" : JSONObject.quote(text)) + ")";
        runOnUiThread(() -> appView.evaluateJavascript(js, null));
    }

    private void toastInApp(String msg) {
        appView.evaluateJavascript("window.gmToast && gmToast(" + JSONObject.quote(msg) + ")", null);
    }

    void showAlert(String text) {
        runOnUiThread(() -> {
            if (workerShown) return;
            alertBar.setText(text);
            alertBar.setVisibility(View.VISIBLE);
            alertBar.bringToFront();
        });
    }

    void hideAlert() {
        runOnUiThread(() -> alertBar.setVisibility(View.GONE));
    }

    @Override
    public void onBackPressed() {
        if (workerShown) {
            if (workerView.canGoBack()) workerView.goBack();
            else hideWorker();
        } else if (appView.canGoBack()) {
            appView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        appView.saveState(out);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        if (req == REQ_CAMERA && pendingPermission != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingPermission.deny();
            }
            pendingPermission = null;
        }
    }

    @Override
    protected void onDestroy() {
        auto.stop();
        super.onDestroy();
    }

    /** Pont appelé par l'appli web (réglages ⚙️ → « Tablette Android »). Refusé pour toute autre page. */
    class Bridge {
        private boolean trusted() { return isHost(Uri.parse(appUrl), APP_HOST); }

        @JavascriptInterface
        public String status() { return trusted() ? auto.statusJson() : "{}"; }

        @JavascriptInterface
        public void setToken(String token) { if (trusted()) auto.setToken(token); }

        @JavascriptInterface
        public void setOption(String name, boolean on) { if (trusted()) auto.setOption(name, on); }

        @JavascriptInterface
        public void runNow() { if (trusted()) auto.runNow(); }

        @JavascriptInterface
        public void openCoursesU() { if (trusted()) runOnUiThread(() -> showWorker("https://www.coursesu.com/", "manual", null)); }

        /** Lecture de texte (ML Kit, sur la tablette) : l'appli envoie une image JPEG en base64, reçoit le texte via gmOcrResult. */
        @JavascriptInterface
        public boolean hasOcr() { return trusted(); }

        @JavascriptInterface
        public void ocr(String reqId, String jpegBase64) {
            if (!trusted() || jpegBase64 == null || jpegBase64.length() > 4_000_000) return;
            try {
                byte[] bytes = android.util.Base64.decode(jpegBase64, android.util.Base64.DEFAULT);
                android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) { ocrResult(reqId, null); return; }
                synchronized (MainActivity.this) {
                    if (ocr == null) ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                }
                ocr.process(InputImage.fromBitmap(bmp, 0))
                        .addOnSuccessListener(t -> ocrResult(reqId, t.getText()))
                        .addOnFailureListener(e -> ocrResult(reqId, null));
            } catch (Exception e) {
                ocrResult(reqId, null);
            }
        }

        @JavascriptInterface
        public void prepareAdd(String itemId) {
            if (!trusted()) return;
            pendingAddItem = itemId;
            pendingAddAt = System.currentTimeMillis();
        }
    }
}
