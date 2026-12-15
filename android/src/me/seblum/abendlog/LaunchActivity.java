package me.seblum.abendlog;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

public final class LaunchActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri journal = Uri.parse(getString(R.string.website));
        Intent open = new Intent(Intent.ACTION_VIEW, journal);
        open.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(open);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Open AbendLog in a browser: " + journal, Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
