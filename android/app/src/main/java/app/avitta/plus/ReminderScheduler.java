package app.avitta.plus;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Agenda e cancela alarmes locais offline via AlarmManager para lembretes do AVITTA
 * (10 min antes e no horário), funcionando em segundo plano e com o app fechado.
 */
public final class ReminderScheduler {
    private static final String PREFS = "avitta_reminders";
    private static final String KEY_LIST = "reminders_json";
    public static final String CHANNEL_ID = "avitta_reminders_channel";

    private ReminderScheduler() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID,
                        "Lembretes do AVITTA",
                        NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Avisos programados de compromissos e lembretes avulsos.");
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);
            }
        }
    }

    public static synchronized void sync(Context ctx, JSONArray newList) {
        ensureChannel(ctx);
        SharedPreferences p = prefs(ctx);
        String oldJson = p.getString(KEY_LIST, "[]");

        // Cancela todos os alarmes anteriores que possam ter mudado ou sido concluídos/excluídos
        try {
            JSONArray oldArr = new JSONArray(oldJson);
            for (int i = 0; i < oldArr.length(); i++) {
                JSONObject item = oldArr.getJSONObject(i);
                cancelAlarmForKey(ctx, item.optString("key", ""));
            }
        } catch (Exception ignored) {
        }

        JSONArray sanitized = new JSONArray();
        long now = System.currentTimeMillis();
        if (newList != null) {
            for (int i = 0; i < newList.length(); i++) {
                try {
                    JSONObject item = newList.getJSONObject(i);
                    long triggerAt = item.optLong("triggerAtMs", 0L);
                    String key = item.optString("key", "");
                    if (key.isEmpty() || triggerAt <= now - 30_000L) continue;
                    sanitized.put(item);
                    scheduleItem(ctx, item, Math.max(now + 1000L, triggerAt));
                } catch (Exception ignored) {
                }
            }
        }

        p.edit().putString(KEY_LIST, sanitized.toString()).apply();
    }

    public static synchronized void rescheduleAllFromStore(Context ctx) {
        ensureChannel(ctx);
        String json = prefs(ctx).getString(KEY_LIST, "[]");
        long now = System.currentTimeMillis();
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.getJSONObject(i);
                long triggerAt = item.optLong("triggerAtMs", 0L);
                if (triggerAt > now - 30_000L) {
                    scheduleItem(ctx, item, Math.max(now + 1500L, triggerAt));
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static synchronized void clearAll(Context ctx) {
        SharedPreferences p = prefs(ctx);
        try {
            JSONArray oldArr = new JSONArray(p.getString(KEY_LIST, "[]"));
            for (int i = 0; i < oldArr.length(); i++) {
                cancelAlarmForKey(ctx, oldArr.getJSONObject(i).optString("key", ""));
            }
        } catch (Exception ignored) {
        }
        p.edit().clear().apply();

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancelAll();
        }
    }

    private static PendingIntent buildPendingIntent(Context ctx, JSONObject item, String key, boolean forCancel) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ReminderReceiver.ACTION_FIRE_REMINDER);
        if (item != null) {
            i.putExtra(ReminderReceiver.EXTRA_KEY, key);
            i.putExtra(ReminderReceiver.EXTRA_OCCURRENCE_ID, item.optString("occurrenceId", ""));
            i.putExtra(ReminderReceiver.EXTRA_TITLE, item.optString("title", "Compromisso"));
            i.putExtra(ReminderReceiver.EXTRA_TIME, item.optString("scheduledTime", ""));
            i.putExtra(ReminderReceiver.EXTRA_KIND, item.optString("kind", "due_now"));
            i.putExtra(ReminderReceiver.EXTRA_STANDALONE, item.optBoolean("isStandalone", false));
        }
        int requestCode = key.hashCode();
        int flags = PendingIntent.FLAG_IMMUTABLE | (forCancel ? PendingIntent.FLAG_NO_CREATE : PendingIntent.FLAG_UPDATE_CURRENT);
        return PendingIntent.getBroadcast(ctx, requestCode, i, flags);
    }

    private static void cancelAlarmForKey(Context ctx, String key) {
        if (key == null || key.isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = buildPendingIntent(ctx, null, key, true);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static void scheduleItem(Context ctx, JSONObject item, long triggerAtMs) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        String key = item.optString("key", "");
        if (key.isEmpty()) return;

        PendingIntent pi = buildPendingIntent(ctx, item, key, false);
        if (pi == null) return;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException ignored) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }
    }
}
