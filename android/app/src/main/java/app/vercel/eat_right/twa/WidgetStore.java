package app.vercel.eat_right.twa;

import android.content.Context;
import android.content.SharedPreferences;

/** The widget's key and its last good answer, kept in this app's private storage. */
final class WidgetStore {
    private static final String PREFS = "sportlab_widget";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void saveToken(Context c, String token) {
        prefs(c).edit().putString("token", token).remove("cache").apply();
    }

    static String token(Context c) {
        return prefs(c).getString("token", null);
    }

    static void clearToken(Context c) {
        prefs(c).edit().remove("token").remove("cache").apply();
    }

    static void saveCache(Context c, String json) {
        prefs(c).edit().putString("cache", json).apply();
    }

    static String cache(Context c) {
        return prefs(c).getString("cache", null);
    }
}
