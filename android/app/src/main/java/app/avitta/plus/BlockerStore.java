package app.avitta.plus;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Guarda no aparelho o que o AVITTA mandou: se a barreira está ligada,
 * quais distrações pausar e as janelas das tarefas (início e saída de emergência).
 * O serviço de Acessibilidade lê daqui, mesmo com o AVITTA fechado.
 */
public final class BlockerStore {
    private static final String PREFS = "avitta_blocker";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_DISTRACTIONS = "distractions";
    private static final String KEY_WINDOWS = "windows";

    /** Pacotes essenciais do celular que nunca podem ser bloqueados. */
    private static final Set<String> EXEMPT_PACKAGES = new HashSet<>(Arrays.asList(
            "com.android.dialer",
            "com.google.android.dialer",
            "com.android.incallui",
            "com.android.phone",
            "com.android.server.telecom",
            "com.android.emergency",
            "com.android.settings",
            "com.android.systemui",
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "com.miui.home",
            "com.miui.securitycenter",
            "com.android.contacts",
            "com.google.android.contacts"
    ));

    /** Nome da distração (como aparece no AVITTA) -> pacotes Android. */
    private static final Map<String, List<String>> PACKAGES = new HashMap<>();

    static {
        PACKAGES.put("Instagram", Arrays.asList("com.instagram.android", "com.instagram.lite", "com.instagram.barcelona"));
        PACKAGES.put("WhatsApp", Arrays.asList("com.whatsapp"));
        PACKAGES.put("WhatsApp Business", Arrays.asList("com.whatsapp.w4b"));
        PACKAGES.put("TikTok", Arrays.asList("com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.zhiliaoapp.musically.go"));
        PACKAGES.put("Facebook", Arrays.asList("com.facebook.katana", "com.facebook.lite", "com.facebook.orca"));
        PACKAGES.put("YouTube", Arrays.asList("com.google.android.youtube", "app.revanced.android.youtube"));
        PACKAGES.put("Telegram", Arrays.asList("org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram"));
        PACKAGES.put("Navegadores", Arrays.asList(
                "com.android.chrome", "com.chrome.beta", "org.mozilla.firefox", "com.sec.android.app.sbrowser",
                "com.opera.browser", "com.opera.mini.native", "com.microsoft.emmx", "com.brave.browser",
                "com.duckduckgo.mobile.android", "com.mi.globalbrowser", "com.UCMobile.intl"));
    }

    private BlockerStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void save(Context ctx, boolean enabled, JSONArray distractions, JSONArray windows) {
        prefs(ctx).edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putString(KEY_DISTRACTIONS, distractions == null ? "[]" : distractions.toString())
                .putString(KEY_WINDOWS, windows == null ? "[]" : windows.toString())
                .apply();
    }

    public static void clearAll(Context ctx) {
        prefs(ctx).edit().clear().apply();
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, false);
    }

    public static boolean hasSelectedDistractions(Context ctx) {
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY_DISTRACTIONS, "[]"));
            return arr.length() > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    /** Há tarefa vencida/no horário, não concluída e sem saída de emergência ativa? */
    public static boolean isBarrierActive(Context ctx, long nowMs) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean(KEY_ENABLED, false)) return false;
        if (!hasSelectedDistractions(ctx)) return false;
        try {
            JSONArray windows = new JSONArray(p.getString(KEY_WINDOWS, "[]"));
            for (int i = 0; i < windows.length(); i++) {
                JSONObject w = windows.getJSONObject(i);
                long start = w.optLong("start", Long.MAX_VALUE);
                long exitUntil = w.optLong("exitUntil", 0);
                if (start <= nowMs && nowMs >= exitUntil) return true;
            }
        } catch (Exception ignored) {
            // Dados inválidos: não bloqueia.
        }
        return false;
    }

    /** Título da primeira tarefa que está prendendo a barreira. */
    public static String firstBlockingTitle(Context ctx, long nowMs) {
        try {
            JSONArray windows = new JSONArray(prefs(ctx).getString(KEY_WINDOWS, "[]"));
            for (int i = 0; i < windows.length(); i++) {
                JSONObject w = windows.getJSONObject(i);
                if (w.optLong("start", Long.MAX_VALUE) <= nowMs && nowMs >= w.optLong("exitUntil", 0)) {
                    return w.optString("title", "");
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    public static String firstBlockingOccurrenceId(Context ctx, long nowMs) {
        try {
            JSONArray windows = new JSONArray(prefs(ctx).getString(KEY_WINDOWS, "[]"));
            for (int i = 0; i < windows.length(); i++) {
                JSONObject w = windows.getJSONObject(i);
                if (w.optLong("start", Long.MAX_VALUE) <= nowMs && nowMs >= w.optLong("exitUntil", 0)) {
                    return w.optString("occurrenceId", "");
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    public static boolean isExemptPackage(Context ctx, String pkg) {
        if (pkg == null || pkg.isEmpty()) return true;
        if (pkg.equals(ctx.getPackageName())) return true;
        if (EXEMPT_PACKAGES.contains(pkg)) return true;
        if (pkg.contains("dialer") || pkg.contains("telecom") || pkg.contains("emergency") || pkg.contains("launcher")) {
            return true;
        }
        return false;
    }

    public static boolean isDistraction(Context ctx, String pkg) {
        if (isExemptPackage(ctx, pkg)) return false;
        Set<String> names = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY_DISTRACTIONS, "[]"));
            for (int i = 0; i < arr.length(); i++) names.add(arr.getString(i));
        } catch (Exception ignored) {
        }
        for (String name : names) {
            List<String> pkgs = PACKAGES.get(name);
            if (pkgs != null && pkgs.contains(pkg)) return true;
        }
        if (names.contains("Jogos")) {
            try {
                ApplicationInfo info = ctx.getPackageManager().getApplicationInfo(pkg, 0);
                if (info.category == ApplicationInfo.CATEGORY_GAME) return true;
            } catch (PackageManager.NameNotFoundException ignored) {
            }
        }
        return false;
    }

    public static String appLabel(Context ctx, String pkg) {
        try {
            PackageManager pm = ctx.getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception e) {
            return pkg;
        }
    }
}
