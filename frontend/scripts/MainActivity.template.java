package cn.xueluowusheng.client;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        int inkPine = Color.parseColor("#132018");
        window.setStatusBarColor(inkPine);
        window.setNavigationBarColor(inkPine);
        WindowCompat.setDecorFitsSystemWindows(window, true);

        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        // Guard against Android 15 (API 35+) / OEM forced edge-to-edge overlapping status bar, nav bar, or IME keyboard.
        // On API <= 34 where DecorView already consumes systemBars + IME under adjustResize, incoming insets are 0 (zero double-padding).
        // On API 35+ forced edge-to-edge, incoming bars + IME are non-zero and padded cleanly in one place.
        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(inkPine);
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return insets.inset(bars.left, bars.top, bars.right, bottom);
            });
            ViewCompat.requestApplyInsets(rootView);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            // Prevent Android OS system font magnification from blowing up UI chrome & buttons;
            // readers adjust prose font size smoothly inside the app's own Settings screen.
            settings.setTextZoom(100);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        }
    }
}
