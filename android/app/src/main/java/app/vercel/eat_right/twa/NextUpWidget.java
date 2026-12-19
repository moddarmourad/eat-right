package app.vercel.eat_right.twa;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/** Home-screen widget: the member's next plan item, what comes after, and today's progress. */
public class NextUpWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        final PendingResult pending = goAsync();
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                String json = fetch(app);
                for (int id : ids) manager.updateAppWidget(id, build(app, json));
            } finally {
                pending.finish();
            }
        }).start();
    }

    /** Asks every Sportlab widget on the home screen to update now. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, NextUpWidget.class));
        if (ids.length == 0) return;
        Intent intent = new Intent(context, NextUpWidget.class);
        intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        context.sendBroadcast(intent);
    }

    /** Returns the server's answer, the last good one when offline, or null when not linked. */
    private static String fetch(Context c) {
        String token = WidgetStore.token(c);
        if (token == null) return null;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(c.getString(R.string.widgetApiUrl)).openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code == 401) {
                WidgetStore.clearToken(c);
                return null;
            }
            if (code != 200) return WidgetStore.cache(c);
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < 65536) out.write(buf, 0, n);
            String body = out.toString("UTF-8");
            WidgetStore.saveCache(c, body);
            return body;
        } catch (Exception e) {
            return WidgetStore.cache(c);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static RemoteViews build(Context c, String json) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_next_up);
        Intent open = new Intent(c, LauncherActivity.class);
        open.setAction(Intent.ACTION_VIEW);
        open.setData(Uri.parse(c.getString(R.string.planUrl)));
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.widget_root,
                PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        v.setViewVisibility(R.id.widget_later, View.GONE);
        try {
            if (json == null) {
                show(v, "Sportlab", "Link your plan", "Open the app → Plan → Home-screen widget → Link");
                return v;
            }
            JSONObject o = new JSONObject(json);
            if (o.optBoolean("locked")) {
                show(v, "Sportlab", "Members only", "Your daily plan shows here with a membership");
                return v;
            }
            if (o.optBoolean("empty")) {
                show(v, "Sportlab", "No plan yet", "Open the Plan tab to build your day");
                return v;
            }
            int done = o.optInt("done"), total = o.optInt("total");
            String progress = total > 0 ? String.format(Locale.US, "%d of %d done today", done, total) : "Nothing planned today";
            JSONObject next = o.optJSONObject("next");
            if (next == null) {
                show(v, "TODAY", total > 0 && done == total ? "All done 💪" : "Free for the rest of today", progress);
                return v;
            }
            show(v, "NEXT UP · " + clock(next.optString("time")), next.optString("title"), progress);
            JSONArray later = o.optJSONArray("upcoming");
            if (later != null && later.length() > 0) {
                StringBuilder sb = new StringBuilder("Then ");
                for (int i = 0; i < Math.min(2, later.length()); i++) {
                    JSONObject it = later.getJSONObject(i);
                    if (i > 0) sb.append(" · ");
                    sb.append(clock(it.optString("time"))).append(' ').append(it.optString("title"));
                }
                v.setTextViewText(R.id.widget_later, sb.toString());
                v.setViewVisibility(R.id.widget_later, View.VISIBLE);
            }
        } catch (Exception e) {
            show(v, "Sportlab", "Tap to open your plan", "");
        }
        return v;
    }

    private static void show(RemoteViews v, String label, String title, String sub) {
        v.setTextViewText(R.id.widget_label, label);
        v.setTextViewText(R.id.widget_title, title);
        v.setTextViewText(R.id.widget_sub, sub);
    }

    /** "18:30" → "6:30 PM". */
    private static String clock(String hhmm) {
        try {
            int h = Integer.parseInt(hhmm.substring(0, 2));
            String m = hhmm.substring(3, 5);
            return (h % 12 == 0 ? 12 : h % 12) + ":" + m + (h < 12 ? " AM" : " PM");
        } catch (Exception e) {
            return hhmm;
        }
    }
}
