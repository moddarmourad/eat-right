package app.vercel.eat_right.twa;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** Stores the widget key sent by the Plan tab, refreshes the widget, and goes straight back. */
public class WidgetLinkActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent() == null ? null : getIntent().getData();
        String token = data == null ? null : data.getQueryParameter("token");
        if (token != null && token.matches("[A-Za-z0-9_-]{40,64}")) {
            WidgetStore.saveToken(this, token);
            NextUpWidget.refreshAll(this);
            Toast.makeText(this, "Widget linked. Long-press your home screen → Widgets → Sportlab.", Toast.LENGTH_LONG).show();
        } else {
            Toast.makeText(this, "That link did not work. Tap Link again in the Plan tab.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
