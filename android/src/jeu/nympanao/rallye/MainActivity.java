package jeu.nympanao.rallye;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Affiche le jeu, rangé dans l'application, en plein écran. Aucun accès à Internet n'est demandé. */
public class MainActivity extends Activity {
  private static final String JEU = "file:///android_asset/index.html";
  private WebView vue;

  @Override protected void onCreate(Bundle etat) {
    super.onCreate(etat);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    if (Build.VERSION.SDK_INT >= 28) {
      WindowManager.LayoutParams p = getWindow().getAttributes();
      p.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
          ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
          : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(p);
    }
    vue = new WebView(this);
    vue.setBackgroundColor(Color.rgb(22, 38, 58));
    vue.setOverScrollMode(View.OVER_SCROLL_NEVER);
    WebSettings r = vue.getSettings();
    r.setJavaScriptEnabled(true);
    r.setDomStorageEnabled(true);                      // records et réglages
    r.setMediaPlaybackRequiresUserGesture(false);
    r.setTextZoom(100);
    vue.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
        if (q.getUrl().toString().startsWith("file:///android_asset/")) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, q.getUrl())); } catch (ActivityNotFoundException e) { /* pas de navigateur */ }
        return true;                                   // les liens des crédits s'ouvrent dans le navigateur
      }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        recreate();                                    // mémoire pleine : on relance le jeu au lieu de planter
        return true;
      }
    });
    setContentView(vue);
    vue.loadUrl(JEU);
  }

  @SuppressWarnings("deprecation")
  private void pleinEcran() {
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }

  @Override public void onWindowFocusChanged(boolean actif) { super.onWindowFocusChanged(actif); if (actif) pleinEcran(); }

  @Override protected void onPause() {
    vue.evaluateJavascript("pause(true)", null);
    vue.onPause();
    super.onPause();
  }

  @Override protected void onResume() { super.onResume(); vue.onResume(); }

  @Override protected void onDestroy() { vue.destroy(); super.onDestroy(); }

  /** Bouton Retour : pause pendant la course, menu après, quitte depuis le menu. */
  @SuppressWarnings("deprecation")
  @Override public void onBackPressed() {
    vue.evaluateJavascript("(() => { for (const e of ['e-noms', 'e-credits']) if (!$(e).hidden) { $(e).hidden = true; return 1; }"
        + " if (etat === 'menu') return 0; if (etat === 'pause' || etat === 'fini') retourMenu(); else pause(true); return 1; })()",
        reponse -> { if (!"1".equals(reponse)) finish(); });
  }
}
