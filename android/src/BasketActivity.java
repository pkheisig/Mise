package dev.pkheisig.mise;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.util.*;
import java.io.*;
import org.json.*;

// The AH view has no Android JavascriptInterface and never receives the Mise kitchen key.
public final class BasketActivity extends Activity {
    private static final String CART = "https://www.ah.nl/mijnlijst";
    private WebView shop;
    private Button action;
    private TextView label;
    private String script;
    private final List<Line> lines = new ArrayList<>();
    private int index, generation;
    private boolean running;
    private final Handler timer = new Handler(Looper.getMainLooper());

    private static final class Line {
        final String sku, url;
        final int target;
        int qty, initial=-1;
        Line(JSONObject data) throws JSONException {
            sku=data.getString("sku");
            url=data.getString("url");
            target=data.getInt("target");
            if (!sku.matches("wi[0-9]+") || target<1 || target>99 ||
                !url.matches("https://www\\.ah\\.nl/producten/product/"+sku+"(?:/[a-zA-Z0-9-]+)?/?"))
                throw new JSONException("Invalid item");
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (BufferedReader in=new BufferedReader(new InputStreamReader(getAssets().open("ah.js")))) {
            StringBuilder js=new StringBuilder();
            String row;
            while ((row=in.readLine())!=null) js.append(row).append('\n');
            script=js.toString();
            JSONArray data=new JSONArray(getIntent().getStringExtra("lines"));
            if (data.length()<1 || data.length()>100) throw new JSONException("Invalid count");
            HashSet<String> seen=new HashSet<>();
            for (int i=0;i<data.length();i++) {
                Line l=new Line(data.getJSONObject(i));
                if (!seen.add(l.sku)) throw new JSONException("Duplicate");
                lines.add(l);
            }
        } catch (Exception e) { Toast.makeText(this,"Check the AH products",Toast.LENGTH_LONG).show();finish();return; }
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(20,69,53));
        root.setFitsSystemWindows(true);
        LinearLayout bar=new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        Button close=new Button(this);
        close.setText("Close");
        close.setOnClickListener(v->finish());
        label=new TextView(this);
        label.setTextColor(Color.WHITE);
        label.setPadding(18,12,12,12);
        label.setText("Sign in at AH · "+lines.size()+(lines.size()==1?" product":" products"));
        action=new Button(this);
        action.setText("Add to AH");
        action.setOnClickListener(v->start());
        bar.addView(close);
        bar.addView(label,new LinearLayout.LayoutParams(0,-2,1));
        bar.addView(action);
        root.addView(bar);
        shop=new WebView(this);
        root.addView(shop,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        WebSettings settings=shop.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        shop.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                Uri u=r.getUrl();
                String host=u.getHost();
                return !"https".equals(u.getScheme()) || host==null ||
                    (r.isForMainFrame() && !host.equals("ah.nl") && !host.endsWith(".ah.nl"));
            }
        });
        shop.loadUrl(CART);
    }

    private void start(){
        if (running) return;
        action.setEnabled(false);
        if (!CART.equals(shop.getUrl()) && !(CART+"/").equals(shop.getUrl())) {
            shop.loadUrl(CART);
            label.setText("Check your AH account");
            action.setEnabled(true);
            return;
        }
        running=true;
        label.setText("Checking basket…");
        readBasket(false,0);
    }
    private void evaluate(String args,ValueCallback<String> done){
        int ticket=generation;
        shop.evaluateJavascript(script+"("+args+")",v->{
            if (running && ticket==generation && !isFinishing() && !isDestroyed()) done.onReceiveValue(v);
        });
    }
    private void readBasket(boolean last,int attempt){
        evaluate("null,0,false",value->{
            if ("\"login\"".equals(value)){stop("Sign in at AH");return;}
            if (value==null || value.equals("null")){
                if(attempt<18) timer.postDelayed(()->readBasket(last,attempt+1),500);
                else stop(last?"Check AH basket":"Sign in and open your AH basket");
                return;
            }
            try{
                JSONObject cart=new JSONObject(value);
                if(last){
                    int verified=0;
                    for(Line line:lines){
                        int actual=cart.optInt(line.sku,0);
                        if(actual<line.target){stop("Check AH basket");return;}
                        verified+=Math.max(0,Math.min(actual,line.target)-line.initial);
                    }
                    setResult(RESULT_OK,new Intent().putExtra("cart",cart.toString()).putExtra("added",verified));
                    label.setText(verified+(verified==1?" pack added":" packs added"));
                    running=false;
                    action.setText("Done");
                    action.setEnabled(true);
                    action.setOnClickListener(v->finish());
                    return;
                }
                for(Line line:lines){
                    line.qty=cart.optInt(line.sku,0);
                    if(line.initial<0)line.initial=line.qty;
                }
                index=0;
                next();
            }catch(JSONException e){stop("Check AH basket");}
        });
    }
    private void next(){
        while(index<lines.size() && lines.get(index).qty>=lines.get(index).target)index++;
        if(index==lines.size()){
            label.setText("Verifying basket…");
            shop.loadUrl(CART);
            timer.postDelayed(()->readBasket(true,0),1200);
            return;
        }
        Line line=lines.get(index);
        label.setText("Adding "+(index+1)+" of "+lines.size());
        shop.loadUrl(line.url);
        timer.postDelayed(()->check(line,false,0),1000);
    }
    private void check(Line line,boolean after,int attempt){
        String args=JSONObject.quote(line.sku)+","+line.qty+",";
        evaluate(args+"false",value->{
            if ("\"login\"".equals(value)){stop("Sign in at AH");return;}
            int wanted=line.qty+(after?1:0);
            if(!String.valueOf(wanted).equals(value)){
                if(attempt<24 && ("null".equals(value) || String.valueOf(line.qty).equals(value) || !after))
                    timer.postDelayed(()->check(line,after,attempt+1),400);
                else stop("Check "+line.sku+" in AH");
                return;
            }
            if(after){
                line.qty++;
                if(line.qty==line.target){index++;timer.postDelayed(this::next,900);}
                else timer.postDelayed(()->check(line,false,0),600);
                return;
            }
            evaluate(args+"true",ok->{
                if(!"true".equals(ok)){stop("Check "+line.sku+" in AH");return;}
                timer.postDelayed(()->check(line,true,0),500);
            });
        });
    }
    private void stop(String message){
        running=false;
        generation++;
        label.setText(message);
        action.setText("Retry");
        action.setEnabled(true);
    }
    @Override protected void onDestroy(){
        running=false;
        timer.removeCallbacksAndMessages(null);
        if(shop!=null)shop.destroy();
        super.onDestroy();
    }
}
