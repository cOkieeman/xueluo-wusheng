package cn.xueluowusheng.client;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private final ExecutorService exportExecutor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<Intent> createDocumentLauncher;
    private volatile String pendingExportRequestId = null;
    private volatile byte[] pendingExportBytes = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        createDocumentLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                final String reqId = pendingExportRequestId;
                final byte[] data = pendingExportBytes;
                pendingExportRequestId = null;
                pendingExportBytes = null;
                if (reqId == null) return;

                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    resolveExportToJs(reqId, false, true, "已取消保存");
                    return;
                }
                final Uri uri = result.getData().getData();
                if (data == null) {
                    resolveExportToJs(reqId, false, false, "导出内容为空");
                    return;
                }
                exportExecutor.execute(() -> {
                    try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                        if (out == null) {
                            resolveExportToJs(reqId, false, false, "无法写入目标文件");
                            return;
                        }
                        out.write(data);
                        out.flush();
                        resolveExportToJs(reqId, true, false, "已保存");
                    } catch (Exception ex) {
                        resolveExportToJs(reqId, false, false, "保存失败：" + (ex.getMessage() != null ? ex.getMessage() : "写入异常"));
                    }
                });
            }
        );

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
            webView.addJavascriptInterface(new NativeExportBridge(), "XueluoAndroidNative");
        }
    }

    @Override
    public void onDestroy() {
        exportExecutor.shutdownNow();
        super.onDestroy();
    }

    private void resolveExportToJs(String requestId, boolean saved, boolean canceled, String message) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        String js = "window.__xueluoResolveAndroidExport && window.__xueluoResolveAndroidExport("
            + JSONObject.quote(requestId) + ","
            + (saved ? "true" : "false") + ","
            + (canceled ? "true" : "false") + ","
            + JSONObject.quote(message != null ? message : "") + ");";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void launchCreateDocument(String requestId, String fileName, String mimeType, byte[] data) {
        runOnUiThread(() -> {
            if (pendingExportRequestId != null) {
                resolveExportToJs(requestId, false, false, "已有导出窗口正在打开");
                return;
            }
            pendingExportRequestId = requestId;
            pendingExportBytes = data;
            try {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType((mimeType != null && !mimeType.isEmpty()) ? mimeType : "application/octet-stream");
                intent.putExtra(Intent.EXTRA_TITLE, (fileName != null && !fileName.isEmpty()) ? fileName : "xueluo-export.txt");
                createDocumentLauncher.launch(intent);
            } catch (Exception ex) {
                pendingExportRequestId = null;
                pendingExportBytes = null;
                resolveExportToJs(requestId, false, false, "系统未提供文件保存选择器");
            }
        });
    }

    private class NativeExportBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void saveTextFile(String requestId, String fileName, String mimeType, String textContent) {
            byte[] bytes = (textContent != null ? textContent : "").getBytes(StandardCharsets.UTF_8);
            launchCreateDocument(requestId, fileName, mimeType, bytes);
        }

        @JavascriptInterface
        public void saveBase64File(String requestId, String fileName, String mimeType, String base64Content) {
            try {
                byte[] bytes = Base64.decode(base64Content != null ? base64Content : "", Base64.DEFAULT);
                launchCreateDocument(requestId, fileName, mimeType, bytes);
            } catch (IllegalArgumentException ex) {
                resolveExportToJs(requestId, false, false, "文件编码无效");
            }
        }

        @JavascriptInterface
        public boolean shareText(String title, String textContent) {
            try {
                runOnUiThread(() -> {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "哀鸿 · 雪落无声");
                    sendIntent.putExtra(Intent.EXTRA_TEXT, textContent != null ? textContent : "");
                    startActivity(Intent.createChooser(sendIntent, title != null ? title : "分享内容"));
                });
                return true;
            } catch (Exception ex) {
                return false;
            }
        }
    }
}
