package com.drjackchang.lian;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 鎖定畫面上的全螢幕來電：點亮螢幕、不用解鎖就能看到誰打來，按接聽或拒接。
 * 接聽 → 開主畫面並自動接起（主畫面在通話中也能顯示在鎖定畫面上）。
 */
public class IncomingCallActivity extends Activity {

    private String callId, chatId;
    private boolean registered = false;

    private final BroadcastReceiver ended = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            String id = i.getStringExtra(IncomingCall.EXTRA_CALL_ID);
            if (id == null || id.equals(callId)) finish();
        }
    };

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        render(getIntent());
        IntentFilter f = new IntentFilter(IncomingCall.ACTION_ENDED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(ended, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(ended, f);
        registered = true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        render(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // 已經結束的來電（例如對方取消後才點到通知）不要再顯示
        if (callId == null || !callId.equals(IncomingCall.ringingId)) finish();
    }

    @Override
    protected void onDestroy() {
        if (registered) unregisterReceiver(ended);
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        // 返回鍵不拒接，只是收起畫面（通知仍在響）
        moveTaskToBack(true);
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void render(Intent in) {
        callId = in.getStringExtra(IncomingCall.EXTRA_CALL_ID);
        chatId = in.getStringExtra(IncomingCall.EXTRA_CHAT_ID);
        String name = in.getStringExtra(IncomingCall.EXTRA_NAME);
        if (name == null || name.isEmpty()) name = "Lian";
        boolean video = in.getBooleanExtra(IncomingCall.EXTRA_VIDEO, false);
        boolean en = in.getBooleanExtra(IncomingCall.EXTRA_EN, false);

        FrameLayout root = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { Color.parseColor("#1f2a37"), Color.parseColor("#0b1118") });
        root.setBackground(bg);

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.VERTICAL);
        top.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        topLp.topMargin = dp(110);
        root.addView(top, topLp);

        TextView av = new TextView(this);
        String initial = name.substring(0, name.offsetByCodePoints(0, 1));
        av.setText(initial.toUpperCase());
        av.setTextColor(Color.WHITE);
        av.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44);
        av.setGravity(Gravity.CENTER);
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(getResources().getColor(R.color.lian_accent, null));
        av.setBackground(circle);
        top.addView(av, new LinearLayout.LayoutParams(dp(112), dp(112)));

        TextView nm = new TextView(this);
        nm.setText(name);
        nm.setTextColor(Color.WHITE);
        nm.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        nm.setTypeface(Typeface.DEFAULT_BOLD);
        nm.setGravity(Gravity.CENTER);
        nm.setPadding(dp(24), dp(20), dp(24), 0);
        top.addView(nm);

        TextView sub = new TextView(this);
        sub.setText("Lian " + (en ? (video ? "video call" : "voice call") : (video ? "視訊來電" : "語音來電")));
        sub.setTextColor(Color.parseColor("#b8c2cc"));
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(8), 0, 0);
        top.addView(sub);

        LinearLayout btns = new LinearLayout(this);
        btns.setOrientation(LinearLayout.HORIZONTAL);
        btns.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams bLp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        bLp.bottomMargin = dp(90);
        root.addView(btns, bLp);

        btns.addView(button(en ? "Decline" : "拒接", "#e5484d", "✕", v -> decline()));
        View gap = new View(this);
        btns.addView(gap, new LinearLayout.LayoutParams(dp(96), 1));
        btns.addView(button(en ? "Answer" : "接聽", "#30a46c", video ? "▶" : "✆", v -> answer()));

        setContentView(root);
    }

    private View button(String label, String color, String glyph, View.OnClickListener click) {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView b = new TextView(this);
        b.setText(glyph);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        b.setGravity(Gravity.CENTER);
        GradientDrawable c = new GradientDrawable();
        c.setShape(GradientDrawable.OVAL);
        c.setColor(Color.parseColor(color));
        b.setBackground(c);
        b.setOnClickListener(click);
        b.setContentDescription(label);
        col.addView(b, new LinearLayout.LayoutParams(dp(76), dp(76)));
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(Color.WHITE);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setPadding(0, dp(10), 0, 0);
        col.addView(t);
        return col;
    }

    private void answer() {
        String id = callId;
        IncomingCall.cancel(this, id);
        startActivity(IncomingCall.answerIntent(this, id, chatId));
        finish();
    }

    private void decline() {
        String id = callId;
        IncomingCall.cancel(this, id);
        Context app = getApplicationContext();
        new Thread(() -> IncomingCall.declineOnServer(app, id)).start();
        finish();
    }
}
