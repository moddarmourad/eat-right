package app.vercel.eat_right.twa;

import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

/** Opens Sportlab full-screen in Chrome (Trusted Web Activity). */
public class LauncherActivity extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Setting an orientation crashes translucent activities on Android 8.0 and below.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri uri = super.getLaunchingUrl();
        // Links opened from outside (search results, shared links) still tell the site it runs in this app.
        if (uri != null && uri.getQueryParameter("app") == null) {
            uri = uri.buildUpon()
                    .appendQueryParameter("source", "play")
                    .appendQueryParameter("app", "android2")
                    .build();
        }
        return uri;
    }
}
