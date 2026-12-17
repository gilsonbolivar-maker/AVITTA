package app.avitta.plus;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Tela escura com destaque verde-limão oficial do AVITTA exibida por cima do app pausado. */
public class BlockActivity extends Activity {
    public static final String EXTRA_APP_NAME = "app_name";
    public static final String EXTRA_TASK_TITLE = "task_title";
    public static final String EXTRA_OCCURRENCE_ID = "occurrence_id";

    private int dp(int v) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        render(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        render(intent);
    }

    private void render(Intent intent) {
        String appName = intent != null ? intent.getStringExtra(EXTRA_APP_NAME) : null;
        String task = intent != null ? intent.getStringExtra(EXTRA_TASK_TITLE) : null;
        String occId = intent != null ? intent.getStringExtra(EXTRA_OCCURRENCE_ID) : null;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#111111"));
        root.setPadding(dp(24), dp(32), dp(24), dp(32));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#353941"));
        cardBg.setCornerRadius(dp(24));
        card.setBackground(cardBg);
        card.setPadding(dp(24), dp(28), dp(24), dp(28));
        card.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView badge = new TextView(this);
        badge.setText("A");
        badge.setTextSize(28);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setTextColor(Color.parseColor("#D7FF3F"));
        badge.setGravity(Gravity.CENTER);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#1C1E22"));
        badgeBg.setStroke(dp(2), Color.parseColor("#D7FF3F"));
        badgeBg.setCornerRadius(dp(16));
        badge.setBackground(badgeBg);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(dp(64), dp(64));
        badgeLp.gravity = Gravity.CENTER_HORIZONTAL;
        badge.setLayoutParams(badgeLp);
        card.addView(badge);

        TextView overline = new TextView(this);
        overline.setText("AVITTA · APLICATIVO EM PAUSA");
        overline.setTextSize(12);
        overline.setTypeface(Typeface.DEFAULT_BOLD);
        overline.setTextColor(Color.parseColor("#D7FF3F"));
        overline.setGravity(Gravity.CENTER);
        overline.setPadding(0, dp(16), 0, dp(6));
        card.addView(overline);

        TextView title = new TextView(this);
        String safeApp = (appName == null || appName.isEmpty()) ? "Este aplicativo" : appName;
        title.setText(safeApp + " está em pausa agora");
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.parseColor("#FFFFFF"));
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(2), 0, dp(10));
        card.addView(title);

        TextView body = new TextView(this);
        String t = (task == null || task.isEmpty()) ? "um compromisso pendente" : "“" + task + "”";
        body.setText("Motivo: você decidiu fazer " + t + " e o horário já chegou.\nConclua com foto, reagende ou use a saída de emergência de 10 min no AVITTA.");
        body.setTextSize(15);
        body.setTextColor(Color.parseColor("#E5E7EB"));
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, 0, 0, dp(24));
        card.addView(body);

        Button open = makeButton("Abrir AVITTA", "#D7FF3F", Color.parseColor("#111111"));
        open.setOnClickListener(v -> {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            i.putExtra("avitta_open_discipline", true);
            if (occId != null && !occId.isEmpty()) {
                i.putExtra("avitta_open_occurrence_id", occId);
            }
            startActivity(i);
            finish();
        });
        card.addView(open);

        Button home = makeButton("Voltar à tela inicial", "#25282E", Color.parseColor("#FFFFFF"));
        home.setOnClickListener(v -> goHome());
        LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) home.getLayoutParams();
        lp.topMargin = dp(12);
        card.addView(home);

        root.addView(card);
        setContentView(root);
    }

    private Button makeButton(String text, String bg, int fg) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(fg);
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(bg));
        d.setCornerRadius(dp(16));
        b.setBackground(d);
        b.setMinHeight(dp(54));
        b.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        return b;
    }

    private void goHome() {
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(home);
        finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goHome();
    }
}
