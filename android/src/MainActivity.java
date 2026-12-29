package dev.pkheisig.mise;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.*;

public final class MainActivity extends Activity {
    static final String SITE = "https://mise-kitchen.pkheisig.workers.dev";
    private WebView web;
    private PermissionRequest camera;
    private ValueCallback<Uri[]> picker;
    private boolean installing;
    private String export;

    private boolean trusted(Uri url) {
        return "https".equals(url.getScheme()) && "mise-kitchen.pkheisig.workers.dev".equals(url.getEncodedAuthority());
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getSystemService(NotificationManager.class).cancel(Updates.NOTICE);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(20,69,53));
        root.addView(web);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        WebSettings options = web.getSettings();
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        options.setAllowFileAccess(false);
        options.setAllowContentAccess(false);
        options.setGeolocationEnabled(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setUserAgentString(options.getUserAgentString()+" MiseAndroid/"+Updates.version(this));
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url=req.getUrl();
                if (!req.isForMainFrame()) return true;
                if (trusted(url)) {
                    if (url.getPath().equals("/native/basket")) {
                        if (req.hasGesture() && trusted(Uri.parse(view.getUrl()))) {
                            web.evaluateJavascript("window.miseBasket",value->{
                                if (value!=null && value.startsWith("[") && value.length()<100000)
                                    startActivityForResult(new Intent(MainActivity.this,BasketActivity.class).putExtra("lines",value),6);
                            });
                        }
                        return true;
                    }
                    if (url.getPath().equals("/native/update") || url.getPath().equals("/native/export")) {
                        if (req.hasGesture() && trusted(Uri.parse(view.getUrl()))) {
                            if (url.getPath().endsWith("update")) startUpdate();
                            else saveExport();
                        }
                        return true;
                    }
                    return false;
                }
                if ("https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,url)); }
                    catch (ActivityNotFoundException e) { message("No browser available"); }
                }
                return true;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !isFinishing() && !isDestroyed()) {
                    if ("/open".equals(request.getUrl().getPath())) {
                        // An older offline worker only knows how to serve the root.
                        view.loadUrl(SITE+"/");
                        return;
                    }
                    new AlertDialog.Builder(MainActivity.this).setTitle("Mise is offline")
                        .setPositiveButton("Retry",(dialog,id)->web.loadUrl(SITE+"/open"))
                        .setNegativeButton("Close",(dialog,id)->finish()).show();
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if (picker!=null) picker.onReceiveValue(null);
                picker=callback;
                Intent choose=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(choose,1); }
                catch(ActivityNotFoundException e) { picker.onReceiveValue(null); picker=null; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!trusted(request.getOrigin()) || !java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) || camera!=null) {
                    request.deny();
                } else if (checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    camera=request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA},2);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (camera==request) camera=null;
            }
        });
        if (Build.VERSION.SDK_INT>=33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::onBackPressed);
        // Old service workers cache "/" even for a newly installed APK.
        // Keep the same origin and kitchen, bypassing only that cached document.
        web.loadUrl(SITE+"/open");
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants) {
        super.onRequestPermissionsResult(code,permissions,grants);
        if (code==5) {
            startUpdate();
            return;
        }
        if (code==2 && camera!=null) {
            if (grants.length>0 && grants[0]==PackageManager.PERMISSION_GRANTED) camera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else camera.deny();
            camera=null;
        }
    }

    private void saveExport() {
        web.evaluateJavascript("window.miseExport",value->{
            try {
                Object result=new JSONTokener(value).nextValue();
                if (!(result instanceof String)) throw new JSONException("No data");
                export=(String)result;
                web.evaluateJavascript("delete window.miseExport",null);
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json").putExtra(Intent.EXTRA_TITLE,"mise.json"),3);
            } catch (Exception e) { message("Export unavailable"); }
        });
    }

    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (request==6 && result==RESULT_OK && data!=null && trusted(Uri.parse(web.getUrl()))) {
            try {
                JSONObject cart=new JSONObject(data.getStringExtra("cart"));
                web.evaluateJavascript("window.miseBasketResult?.("+cart+","+data.getIntExtra("added",0)+")",null);
            } catch (JSONException e) { message("Check your AH basket"); }
        } else if (request==1 && picker!=null) {
            Uri image=result==RESULT_OK && data!=null?data.getData():null;
            picker.onReceiveValue(image!=null && "content".equals(image.getScheme())?new Uri[]{image}:null);
            picker=null;
        } else if (request==3) {
            String json=export; export=null;
            if (json!=null && result==RESULT_OK && data!=null && data.getData()!=null) {
                new Thread(()->{
                    try (OutputStream out=getContentResolver().openOutputStream(data.getData())) {
                        out.write(json.getBytes(StandardCharsets.UTF_8));
                    } catch(Exception e) { runOnUiThread(()->message("Export failed")); }
                }).start();
            }
        } else if (request==4 && getPackageManager().canRequestPackageInstalls()) startUpdate();
    }

    void message(String text) { Toast.makeText(this,text,Toast.LENGTH_SHORT).show(); }
    private void startUpdate() {
        if (installing) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            try {
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())),4);
            } catch(ActivityNotFoundException e) { message("Allow installs from Mise in Settings"); }
            return;
        }
        // Only ask once, when an update is requested. Declining never blocks installation.
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
                && !getPreferences(0).getBoolean("asked",false)) {
            getPreferences(0).edit().putBoolean("asked",true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},5);
            return;
        }
        message("Downloading update…");
        installing=true;
        new Thread(()->{
            try { Updates.install(this); }
            catch(Exception e) { runOnUiThread(()->message("Update failed. Try again.")); }
            finally { runOnUiThread(()->installing=false); }
        }).start();
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(d){d.close();return true}const b=document.querySelector('[data-do=cancelPick]');if(!b)return false;b.click();return true})()",v->{
            if (!"true".equals(v)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        if (picker!=null) picker.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}
