package app.avitta.plus;

import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;

/**
 * Serviço de Acessibilidade: percebe qual pacote está em primeiro plano e, se for uma
 * distração durante uma tarefa pendente, cobre a tela com a pausa do AVITTA.
 * Inclusive se o app escolhido já estiver aberto quando o horário chegar.
 * Não lê conteúdo das telas nem guarda histórico de apps visitados.
 */
public class AvittaBlockerService extends AccessibilityService {
    public static final String ACTION_RECHECK_BLOCKER = "app.avitta.plus.ACTION_RECHECK_BLOCKER";
    private static final long CHECK_INTERVAL_MS = 10_000L;

    private volatile String currentForegroundPkg = null;
    private String lastBlockedPkg = null;
    private long lastBlockedAt = 0;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable periodicCheck = new Runnable() {
        @Override
        public void run() {
            evaluateCurrentPackage();
            handler.postDelayed(this, CHECK_INTERVAL_MS);
        }
    };

    private final BroadcastReceiver recheckReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            evaluateCurrentPackage();
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        IntentFilter filter = new IntentFilter(ACTION_RECHECK_BLOCKER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(recheckReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(recheckReceiver, filter);
        }
        handler.removeCallbacks(periodicCheck);
        handler.postDelayed(periodicCheck, CHECK_INTERVAL_MS);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) return;
        String pkg = pkgCs.toString();
        if (pkg.isEmpty() || "android".equals(pkg) || "com.android.systemui".equals(pkg)) return;

        currentForegroundPkg = pkg;
        evaluatePackage(pkg);
    }

    private void evaluateCurrentPackage() {
        String pkg = currentForegroundPkg;
        if (pkg != null) {
            evaluatePackage(pkg);
        }
    }

    private void evaluatePackage(String pkg) {
        long now = System.currentTimeMillis();
        if (!BlockerStore.isDistraction(this, pkg)) return;
        if (!BlockerStore.isBarrierActive(this, now)) return;

        if (pkg.equals(lastBlockedPkg) && now - lastBlockedAt < 1800) return;
        lastBlockedPkg = pkg;
        lastBlockedAt = now;

        Intent i = new Intent(this, BlockActivity.class);
        i.putExtra(BlockActivity.EXTRA_APP_NAME, BlockerStore.appLabel(this, pkg));
        i.putExtra(BlockActivity.EXTRA_TASK_TITLE, BlockerStore.firstBlockingTitle(this, now));
        i.putExtra(BlockActivity.EXTRA_OCCURRENCE_ID, BlockerStore.firstBlockingOccurrenceId(this, now));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        startActivity(i);
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onDestroy() {
        handler.removeCallbacks(periodicCheck);
        currentForegroundPkg = null;
        try {
            unregisterReceiver(recheckReceiver);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
