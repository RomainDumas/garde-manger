package fr.gardemanger;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Toutes les 30 s : complète les fiches qui ont un lien Courses U, et met au panier Courses U
 * les aliments en rachat automatique devenus critiques (seulement ceux qui ont un lien Courses U).
 * Tout se passe dans le Courses U intégré, avec la connexion de l'utilisateur, en cliquant les boutons
 * de la fiche produit. Ne valide jamais de commande. Si Courses U demande une connexion ou une
 * vérification anti-robot, l'automatisation s'arrête et affiche un bandeau : c'est à l'utilisateur d'agir.
 */
class Automation {
    private static final String SUPA_URL = "https://srtektusxcbcdxlopgks.supabase.co";
    private static final String SUPA_KEY = "sb_publishable_GSGc3WgFUNxaFJw9tqF1Dw_4H1v3-Dd";
    private static final String SCRIPTS = MainActivity.APP_URL + "scripts/";
    private static final long PERIOD = 30_000, RETRY = 3_600_000, JOB_TIMEOUT = 75_000, SCRIPTS_TTL = 3_600_000;
    private static final Pattern PRODUCT_URL = Pattern.compile("^https://www\\.coursesu\\.com/p/[^?#]+\\.html$");
    private static final Pattern CHALLENGE = Pattern.compile("(?i)un instant|just a moment|attention required");

    private final MainActivity act;
    private final WebView worker;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final SharedPreferences prefs;
    private final Map<String, Long> skip = new HashMap<>();
    private final LinkedList<JSONObject> journal = new LinkedList<>();
    private final List<Job> queue = new ArrayList<>();

    private volatile boolean busy, pausedForUser, needUser, stopped;
    // Connexion Courses U demandée : seul le panier attend, les fiches continuent
    private volatile boolean cartBlocked;
    // Relecture hebdomadaire des prix : la nuit (1 h – 6 h), ou tout de suite avec « Vérifier maintenant »
    private volatile boolean forceRefresh;
    private static final long REFRESH_SKIP = 20 * 3600_000L;
    private volatile String state = "Démarrage…";
    private volatile long lastRun;
    // Visite de Courses U en fond : garde la session active et vérifie compte + magasin
    private static final String VISIT_URL = "https://www.coursesu.com/";
    private static final long VISIT_PERIOD = 150 * 60_000L, VISIT_RETRY = 30 * 60_000L;
    private static final long SESSION_FRESH = 10 * 60_000L; // avant un ajout, la connexion doit avoir été vue depuis moins de 10 min
    private volatile long sessionOkAt, nextVisit;
    private volatile String extractor, cartScript, stateScript;
    private long scriptsAt;
    private Job current;
    private boolean workerUsed;
    private Runnable pendingEval;

    private static class Job {
        String kind, id, url, name;
        double oldPrice = Double.NaN;
        int target;
        boolean evaluated;
        int waits;
        final AtomicBoolean closed = new AtomicBoolean(false);
    }

    Automation(MainActivity act, WebView worker) {
        this.act = act;
        this.worker = worker;
        this.prefs = act.getSharedPreferences("gm", Context.MODE_PRIVATE);
        extractor = prefs.getString("extractor", null);
        cartScript = prefs.getString("cartScript", null);
        stateScript = prefs.getString("stateScript", null);
        nextVisit = prefs.getLong("nextVisit", 0);
        try {
            JSONArray old = new JSONArray(prefs.getString("journal", "[]"));
            for (int i = 0; i < old.length(); i++) journal.add(old.getJSONObject(i));
        } catch (JSONException ignored) { }
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (stopped) return;
            ui.removeCallbacks(this);
            ui.postDelayed(this, PERIOD);
            if (!busy && !pausedForUser && !needUser) cycle();
        }
    };

    void start() {
        io.execute(() -> { try { loadScripts(); } catch (IOException ignored) { } });
        ui.postDelayed(tick, 4000);
    }

    String stateScript() { return stateScript; }

    void stop() {
        stopped = true;
        ui.removeCallbacksAndMessages(null);
        io.shutdownNow();
    }

    void setToken(String token) {
        prefs.edit().putString("token", token == null ? "" : token.trim()).apply();
        log(token == null || token.isEmpty() ? "Automatisation désactivée" : "Automatisation activée sur cette tablette");
        runNow();
    }

    void setOption(String name, boolean on) {
        if (!name.equals("cart") && !name.equals("enrich")) return;
        prefs.edit().putBoolean(name, on).apply();
    }

    void runNow() {
        ui.post(() -> {
            skip.clear();
            needUser = false;
            cartBlocked = false;
            forceRefresh = true;
            nextVisit = 0;
            act.hideAlert();
            if (!busy && !pausedForUser) cycle();
        });
    }

    void pauseForUser() {
        pausedForUser = true;
        if (current != null) current.closed.set(true);
        current = null;
        queue.clear();
        busy = false;
    }

    /** Connexion et magasin constatés sur une page Courses U (visite en fond ou panneau). */
    void sessionOk() {
        long now = System.currentTimeMillis();
        if (now - sessionOkAt < 30_000) return; // le panneau ouvert le signale toutes les 1,5 s
        sessionOkAt = now;
        planVisit(VISIT_PERIOD);
        if (prefs.getLong("loggedSince", 0) == 0) {
            prefs.edit().putLong("loggedSince", now).apply();
            log("✓ Connecté à Courses U, magasin choisi");
        }
        CookieManager.getInstance().flush(); // la connexion survit à un redémarrage de la tablette
    }

    private void planVisit(long delay) {
        nextVisit = System.currentTimeMillis() + delay;
        prefs.edit().putLong("nextVisit", nextVisit).apply();
    }

    void resumeFromUser() {
        if (cartBlocked && System.currentTimeMillis() - sessionOkAt > SESSION_FRESH) nextVisit = 0; // toujours déconnecté ? on revérifie
        pausedForUser = false;
        needUser = false;
        cartBlocked = false;
        skip.clear();
        ui.postDelayed(() -> { if (!busy && !pausedForUser) cycle(); }, 1500);
    }

    synchronized String statusJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", !prefs.getString("token", "").isEmpty());
            o.put("state", state);
            o.put("lastRun", lastRun);
            o.put("needUser", needUser || cartBlocked);
            o.put("cart", prefs.getBoolean("cart", true));
            o.put("enrich", prefs.getBoolean("enrich", true));
            o.put("journal", new JSONArray(journal));
        } catch (JSONException ignored) { }
        return o.toString();
    }

    private synchronized void log(String msg) {
        JSONObject e = new JSONObject();
        try { e.put("t", System.currentTimeMillis()); e.put("msg", msg); } catch (JSONException ignored) { }
        journal.addFirst(e);
        while (journal.size() > 40) journal.removeLast();
        prefs.edit().putString("journal", new JSONArray(journal).toString()).apply();
    }

    private boolean skipped(String key) {
        Long until = skip.get(key);
        return until != null && until > System.currentTimeMillis();
    }

    /* ---------------- Cycle ---------------- */

    private void cycle() {
        busy = true;
        final String token = prefs.getString("token", "");
        final boolean doEnrich = prefs.getBoolean("enrich", true), doCart = prefs.getBoolean("cart", true);
        io.execute(() -> {
            try {
                if (token.isEmpty()) { state = "Non activée : réglages ⚙️ → Tablette Android"; finish(); return; }
                loadScripts();
                List<Job> jobs = new ArrayList<>();
                int noLink = 0;
                List<Job> cartJobs = new ArrayList<>();
                if (doCart && !needUser && !cartBlocked) {
                    JSONArray rows = new JSONArray(rpc(token, "get_shopping_list", new JSONObject()));
                    for (int i = 0; i < rows.length(); i++) {
                        JSONObject r = rows.getJSONObject(i);
                        if (r.optDouble("qty_missing", 0) <= 0 || "not_found".equals(r.optString("cart_status"))) continue;
                        String url = cleanUrl(r.optString("u_url", ""));
                        if (!PRODUCT_URL.matcher(url).matches()) { noLink++; continue; }
                        Job j = job("cart", r, url);
                        j.target = (int) Math.max(1, Math.ceil(r.optDouble("qty_to_order", 1)));
                        if (!skipped("cart" + j.id)) cartJobs.add(j);
                    }
                }
                if (doEnrich) {
                    JSONArray rows = new JSONArray(rpc(token, "get_enrich_todo", new JSONObject()));
                    for (int i = 0; i < rows.length(); i++) {
                        JSONObject r = rows.getJSONObject(i);
                        String url = cleanUrl(r.optString("u_url", ""));
                        Job j = job("enrich", r, url);
                        if (!PRODUCT_URL.matcher(url).matches()) {
                            if (!skipped("enrich" + j.id)) { skip.put("enrich" + j.id, System.currentTimeMillis() + RETRY); log("Lien ignoré (pas une fiche produit Courses U) : " + url); }
                            continue;
                        }
                        if (!skipped("enrich" + j.id)) jobs.add(j);
                    }
                }
                // Visite en fond quand c'est l'heure, et toujours avant un ajout si la connexion n'a pas été vue récemment
                long now = System.currentTimeMillis();
                if (doCart && !cartBlocked && (now >= nextVisit || (!cartJobs.isEmpty() && now - sessionOkAt > SESSION_FRESH))) {
                    Job v = new Job();
                    v.kind = "visit"; v.id = ""; v.name = "visite de Courses U"; v.url = VISIT_URL;
                    jobs.add(v);
                }
                jobs.addAll(cartJobs); // les fiches d'abord : elles ne demandent pas de connexion
                int hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY);
                if (doEnrich && (forceRefresh || (hour >= 1 && hour < 6))) {
                    forceRefresh = false;
                    try {
                        JSONArray rows = new JSONArray(rpc(token, "get_price_refresh", new JSONObject()));
                        for (int i = 0; i < rows.length(); i++) {
                            JSONObject r = rows.getJSONObject(i);
                            String url = cleanUrl(r.optString("u_url", ""));
                            Job j = job("price", r, url);
                            j.oldPrice = r.isNull("u_price") ? Double.NaN : r.optDouble("u_price");
                            if (PRODUCT_URL.matcher(url).matches() && !skipped("price" + j.id)) jobs.add(j);
                        }
                    } catch (Exception e) {
                        log("Relecture des prix indisponible : relancez supabase/schema.sql (" + e.getMessage() + ")");
                    }
                }
                lastRun = System.currentTimeMillis();
                state = jobs.isEmpty() && cartBlocked ? "Panier en attente : connectez-vous à Courses U (bandeau rouge)"
                        : jobs.isEmpty()
                        ? (noLink > 0 ? noLink + " produit(s) à commander sans lien Courses U" : "À jour")
                        : jobs.size() + " tâche(s) en cours…";
                ui.post(() -> { queue.clear(); queue.addAll(jobs); next(); });
            } catch (Exception e) {
                lastRun = System.currentTimeMillis();
                state = "Erreur : " + e.getMessage();
                log("Erreur : " + e.getMessage());
                finish();
            }
        });
    }

    private Job job(String kind, JSONObject r, String url) {
        Job j = new Job();
        j.kind = kind;
        j.id = r.optString("id");
        j.name = r.optString("name", "");
        j.url = url;
        return j;
    }

    private static String cleanUrl(String u) {
        int q = u.indexOf('?'), h = u.indexOf('#');
        int cut = q >= 0 ? (h >= 0 ? Math.min(q, h) : q) : h;
        return (cut >= 0 ? u.substring(0, cut) : u).trim();
    }

    private void finish() {
        ui.post(() -> {
            current = null;
            queue.clear();
            busy = false;
            if (workerUsed && !act.workerShown) { worker.loadUrl("about:blank"); workerUsed = false; }
        });
    }

    /** Sur le fil principal. */
    private void next() {
        if (pausedForUser || stopped) { busy = false; return; }
        if (queue.isEmpty()) { finish(); return; }
        final Job j = queue.remove(0);
        current = j;
        workerUsed = true;
        worker.loadUrl(j.url);
        ui.postDelayed(() -> {
            if (j.closed.compareAndSet(false, true)) {
                skip.put(j.kind + j.id, System.currentTimeMillis() + RETRY);
                log("Délai dépassé : " + label(j));
                if (j.kind.equals("visit")) visitFailed();
                done(j);
            }
        }, JOB_TIMEOUT);
    }

    private void done(Job j) {
        ui.post(() -> { if (current == j) { current = null; next(); } });
    }

    void onWorkerPageFinished(String url) {
        final Job j = current;
        if (j == null || j.evaluated || url == null || url.startsWith("about:")) return;
        if (pendingEval != null) ui.removeCallbacks(pendingEval);
        pendingEval = () -> evaluate(j); // attendre que le prix et les boutons s'affichent
        ui.postDelayed(pendingEval, 3000);
    }

    private void evaluate(Job j) {
        if (current != j || j.evaluated || j.closed.get()) return;
        String title = worker.getTitle() == null ? "" : worker.getTitle();
        // « Un instant… » se termine souvent seul : on patiente sans rien toucher (environ 20 s), puis on demande à l'utilisateur
        if (CHALLENGE.matcher(title).find() && j.waits++ < 6) {
            pendingEval = () -> evaluate(j);
            ui.postDelayed(pendingEval, 3000);
            return;
        }
        j.evaluated = true;
        String url = worker.getUrl() == null ? "" : worker.getUrl();
        if (CHALLENGE.matcher(title).find()) { askUser(j, "Courses U demande une vérification — touchez ici"); return; }
        if (url.contains("login") || url.contains("connexion")) { needLogin(j); return; }

        if (j.kind.equals("visit")) { checkSession(j, 0); return; }
        if (!j.kind.equals("cart")) {
            worker.evaluateJavascript(extractor, v -> io.execute(() -> handleEnrich(j, v)));
        } else {
            worker.evaluateJavascript("window.__gmResult=null;(" + cartScript.trim() + ")({target:" + j.target + "});void 0", null);
            poll(j, 0);
        }
    }

    /** Lit l'état de la page jusqu'à un signe clair : connecté avec magasin, ou déconnecté / sans magasin. */
    private void checkSession(Job j, int n) {
        if (current != j || j.closed.get()) return;
        worker.evaluateJavascript(stateScript, v -> {
            if (current != j || j.closed.get()) return;
            JSONObject st = null;
            try {
                Object o = new JSONTokener(v == null ? "null" : v).nextValue();
                if (o instanceof JSONObject) st = (JSONObject) o;
            } catch (JSONException ignored) { }
            if (st != null && st.optBoolean("challenge")) { askUser(j, "Courses U demande une vérification — touchez ici"); return; }
            boolean store = st != null && st.optBoolean("store");
            if (st != null && st.optBoolean("logged") && store) {
                if (!j.closed.compareAndSet(false, true)) return;
                sessionOk();
                done(j);
            } else if (n < 10) {
                ui.postDelayed(() -> checkSession(j, n + 1), 1500);
            } else if (st != null && st.optBoolean("loggedOut")) {
                long since = prefs.getLong("loggedSince", 0);
                if (since > 0) log("Déconnecté de Courses U (connexion vue pendant " + duration(System.currentTimeMillis() - since) + ")");
                sessionLost(j);
            } else if (st != null && st.optBoolean("logged")) { // connecté, mais plus de magasin
                sessionLost(j);
            } else {
                if (!j.closed.compareAndSet(false, true)) return;
                log("Visite de Courses U : page illisible, nouvel essai dans 30 min");
                visitFailed();
                done(j);
            }
        });
    }

    private void sessionLost(Job j) {
        sessionOkAt = 0;
        planVisit(VISIT_PERIOD);
        prefs.edit().remove("loggedSince").apply();
        needLogin(j);
    }

    /** Connexion non vérifiée : on ne bloque rien pour un doute, mais les ajouts de ce cycle attendent le prochain essai. */
    private void visitFailed() {
        planVisit(VISIT_RETRY);
        long until = System.currentTimeMillis() + VISIT_RETRY;
        for (Job q : queue) if (q.kind.equals("cart")) skip.put("cart" + q.id, until);
        queue.removeIf(q -> q.kind.equals("cart"));
    }

    private static String duration(long ms) {
        long h = ms / 3600_000L;
        return h >= 48 ? (h / 24) + " jours" : h >= 1 ? h + " h" : Math.max(1, ms / 60_000L) + " min";
    }

    private void poll(Job j, int n) {
        ui.postDelayed(() -> {
            if (current != j || j.closed.get()) return;
            worker.evaluateJavascript("JSON.stringify(window.__gmResult||null)", v -> {
                String s = decode(v);
                if (("null".equals(s) || s == null) && n < 45) poll(j, n + 1);
                else io.execute(() -> handleCart(j, s));
            });
        }, 1000);
    }

    private void askUser(Job j, String msg) {
        if (!j.closed.compareAndSet(false, true)) return;
        needUser = true;
        state = msg.replace(" — touchez ici", "");
        log(state);
        act.showAlert(msg);
        queue.clear();
        current = null;
        busy = false; // la page reste ouverte pour l'utilisateur
    }

    /** Connexion ou magasin manquant : le panier attend l'utilisateur, les fiches restantes continuent. */
    private void needLogin(Job j) {
        if (!j.closed.compareAndSet(false, true)) return;
        String msg = "Reconnectez-vous à Courses U et vérifiez votre magasin : les ajouts au panier attendent — touchez ici";
        if (!cartBlocked) log("Panier en attente : connexion à Courses U nécessaire");
        cartBlocked = true;
        state = "Panier en attente : connectez-vous à Courses U (bandeau rouge)";
        act.showAlert(msg);
        queue.removeIf(q -> q.kind.equals("cart"));
        done(j);
    }

    private void handleEnrich(Job j, String value) {
        if (!j.closed.compareAndSet(false, true)) return;
        try {
            Object parsed = new JSONTokener(value == null ? "null" : value).nextValue();
            JSONObject info = parsed instanceof JSONObject ? (JSONObject) parsed : null;
            boolean ok = info != null && !info.optString("u_product_name").isEmpty()
                    && (!info.isNull("u_price") || !info.isNull("image_path"));
            if (j.kind.equals("price")) {
                // Prix illisible (magasin non choisi, produit retiré…) : on garde l'ancien, nouvel essai la nuit suivante
                if (info == null || info.isNull("u_price")) {
                    skip.put("price" + j.id, System.currentTimeMillis() + REFRESH_SKIP);
                    log("Prix non relu : " + label(j) + " (nouvel essai la nuit prochaine)");
                } else {
                    rpc(prefs.getString("token", ""), "set_item_info", new JSONObject().put("p_id", j.id).put("p_info", info));
                    double p = info.optDouble("u_price");
                    if (Double.isNaN(j.oldPrice) || Math.abs(p - j.oldPrice) > 0.004) {
                        log("💶 Prix mis à jour : " + label(j) + " — " + euro(j.oldPrice) + " → " + euro(p));
                    }
                }
                done(j);
                return;
            }
            if (ok) {
                JSONObject a = new JSONObject().put("p_id", j.id).put("p_info", info);
                rpc(prefs.getString("token", ""), "set_item_info", a);
                String price = info.isNull("u_price") ? "" : " — " + String.valueOf(info.optDouble("u_price")).replace('.', ',') + " €";
                String n = info.optString("name", info.optString("u_product_name"));
                if (!n.isEmpty()) names.put(j.id, n);
                log("✓ Fiche complétée : " + n + price);
            } else {
                skip.put("enrich" + j.id, System.currentTimeMillis() + RETRY);
                log("Page illisible : " + j.url + " — nouvel essai dans 1 h");
            }
        } catch (Exception e) {
            skip.put(j.kind + j.id, System.currentTimeMillis() + (j.kind.equals("price") ? REFRESH_SKIP : RETRY));
            log("Erreur fiche " + label(j) + " : " + e.getMessage());
        }
        done(j);
    }

    private static String euro(double v) {
        return Double.isNaN(v) ? "?" : String.format(java.util.Locale.FRANCE, "%.2f €", v);
    }

    private void handleCart(Job j, String s) {
        if (!j.closed.compareAndSet(false, true)) return;
        String token = prefs.getString("token", "");
        try {
            JSONObject r = s == null || "null".equals(s) ? null : new JSONObject(s);
            String status = r == null ? "erreur" : r.optString("status", "erreur");
            String msg = r == null ? "pas de réponse de la page" : r.optString("msg", "");
            switch (status) {
                case "ok": {
                    int qty = r.optInt("qty", 0), added = r.optInt("added", 0);
                    rpc(token, "set_cart_status", new JSONObject().put("p_id", j.id).put("p_status", "in_cart").put("p_qty", qty).put("p_u_url", j.url));
                    log(added > 0 ? "🛒 Ajouté au panier : " + label(j) + " ×" + added + " (" + qty + " au panier)"
                                  : "🛒 Déjà au panier : " + label(j) + " ×" + qty);
                    if (qty < j.target) {
                        skip.put("cart" + j.id, System.currentTimeMillis() + RETRY);
                        log("   " + label(j) + " : " + (msg.isEmpty() ? "quantité incomplète" : msg));
                    }
                    break;
                }
                case "indisponible":
                    rpc(token, "set_cart_status", new JSONObject().put("p_id", j.id).put("p_status", "not_found").put("p_note", "Indisponible sur U"));
                    log("Indisponible sur Courses U : " + label(j));
                    break;
                case "login":
                    j.closed.set(false);
                    ui.post(() -> needLogin(j));
                    return;
                default:
                    skip.put("cart" + j.id, System.currentTimeMillis() + RETRY);
                    log("Panier — échec pour " + label(j) + " : " + msg + " (nouvel essai dans 1 h)");
            }
        } catch (Exception e) {
            skip.put("cart" + j.id, System.currentTimeMillis() + RETRY);
            log("Panier — erreur pour " + label(j) + " : " + e.getMessage());
        }
        done(j);
    }

    // Noms appris en complétant une fiche (un produit créé avec son seul lien n'a pas encore de nom)
    private final java.util.Map<String, String> names = new java.util.concurrent.ConcurrentHashMap<>();

    private String label(Job j) {
        if (!j.name.isEmpty()) return j.name;
        String n = names.get(j.id);
        return n != null ? n : j.url;
    }

    private static String decode(String v) {
        try {
            Object o = new JSONTokener(v == null ? "null" : v).nextValue();
            return o instanceof String ? (String) o : "null";
        } catch (JSONException e) {
            return "null";
        }
    }

    /* ---------------- Réseau ---------------- */

    private void loadScripts() throws IOException {
        if (extractor != null && cartScript != null && stateScript != null && System.currentTimeMillis() - scriptsAt < SCRIPTS_TTL) return;
        try {
            String e = get(SCRIPTS + "extract-coursesu.js?v=" + System.currentTimeMillis());
            String c = get(SCRIPTS + "panier-coursesu.js?v=" + System.currentTimeMillis());
            String st = get(SCRIPTS + "etat-coursesu.js?v=" + System.currentTimeMillis());
            if (!e.contains("u_product_name") || !c.contains("__gmResult") || !st.contains("canAdd")) throw new IOException("scripts inattendus");
            extractor = e;
            cartScript = c;
            stateScript = st;
            scriptsAt = System.currentTimeMillis();
            prefs.edit().putString("extractor", e).putString("cartScript", c).putString("stateScript", st).apply();
        } catch (IOException e) {
            if (extractor == null || cartScript == null || stateScript == null) throw e; // sinon : on garde la dernière version
        }
    }

    private static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        try {
            if (c.getResponseCode() != 200) throw new IOException(url + " : " + c.getResponseCode());
            return read(c.getInputStream());
        } finally {
            c.disconnect();
        }
    }

    private static String rpc(String token, String fn, JSONObject args) throws IOException, JSONException {
        args.put("p_token", token);
        HttpURLConnection c = (HttpURLConnection) new URL(SUPA_URL + "/rest/v1/rpc/" + fn).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("apikey", SUPA_KEY);
        c.setRequestProperty("Authorization", "Bearer " + SUPA_KEY);
        c.setRequestProperty("Content-Type", "application/json");
        try {
            try (OutputStream o = c.getOutputStream()) { o.write(args.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = c.getResponseCode();
            String body = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            if (code >= 300) throw new IOException(fn + " : " + code + " " + body.substring(0, Math.min(160, body.length())));
            return body;
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try (InputStream i = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            for (int n; (n = i.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }
}
