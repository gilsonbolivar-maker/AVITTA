package app.avitta.plus;

import android.Manifest;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Recebe alarmes de lembrete (mesmo com o app fechado) e eventos do sistema
 * (reinício, mudança de hora/fuso, atualização do app) para manter tudo sincronizado.
 */
public class ReminderReceiver extends BroadcastReceiver {
    public static final String ACTION_FIRE_REMINDER = "app.avitta.plus.ACTION_FIRE_REMINDER";
    public static final String EXTRA_KEY = "reminder_key";
    public static final String EXTRA_OCCURRENCE_ID = "occurrence_id";
    public static final String EXTRA_TITLE = "task_title";
    public static final String EXTRA_TIME = "scheduled_time";
    public static final String EXTRA_KIND = "kind";
    public static final String EXTRA_STANDALONE = "is_standalone";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_TIME_SET.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            ReminderScheduler.rescheduleAllFromStore(context);
            return;
        }

        if (!ACTION_FIRE_REMINDER.equals(action)) return;

        // Reavalia o bloqueio de acessibilidade imediatamente ao chegar o horário do compromisso
        String kind = intent.getStringExtra(EXTRA_KIND);
        boolean isStandalone = intent.getBooleanExtra(EXTRA_STANDALONE, false);
        if (!isStandalone && "due_now".equals(kind)) {
            Intent recheck = new Intent(AvittaBlockerService.ACTION_RECHECK_BLOCKER);
            recheck.setPackage(context.getPackageName());
            context.sendBroadcast(recheck);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        ReminderScheduler.ensureChannel(context);

        String key = intent.getStringExtra(EXTRA_KEY);
        String occId = intent.getStringExtra(EXTRA_OCCURRENCE_ID);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String time = intent.getStringExtra(EXTRA_TIME);

        String safeTitle = (title == null || title.isEmpty()) ? "Compromisso" : title;
        String body;
        if (isStandalone) {
            body = "Lembrete avulso" + (time != null && !time.isEmpty() ? " (" + time + ")" : "") + ": " + safeTitle;
        } else if ("10min_before".equals(kind)) {
            body = "Faltam 10 minutos para: " + safeTitle + (time != null && !time.isEmpty() ? " (" + time + ")" : "");
        } else {
            body = "Chegou a hora de cumprir: " + safeTitle + (time != null && !time.isEmpty() ? " (" + time + ")" : "");
        }

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (occId != null && !occId.isEmpty() && !isStandalone) {
            tapIntent.putExtra("avitta_open_occurrence_id", occId);
        }

        int notifId = (key != null ? key.hashCode() : (int) System.currentTimeMillis());
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                notifId,
                tapIntent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, ReminderScheduler.CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("AVITTA")
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
    }
}
