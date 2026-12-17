package africa.wma.livylisten;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.JavaScriptReplyProxy;
import java.util.Collections;
import org.json.JSONObject;

public class MainActivity extends Activity {
    static final String ORIGIN = "https://nildaproduction.github.io";
    static final String PATH = "/wma-operations-hub/";
    static final String START = ORIGIN + PATH + "index.html?listen=1&native=1";
    private WebView web;
    private String active;
    private JavaScriptReplyProxy reply;
    private boolean starting, permissionUiPending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        if(android.os.Build.VERSION.SDK_INT>=30)web.setOnApplyWindowInsetsListener((view,insets)->{
            android.graphics.Insets edges=insets.getInsets(android.view.WindowInsets.Type.systemBars());
            view.setPadding(edges.left,edges.top,edges.right,edges.bottom);
            return insets;
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return true;
                Uri u = r.getUrl();
                if (trusted(u)) return false;
                if ("https".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch(Exception ignored) {}
                return true;
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                if (active != null) cancel();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web,"LivyNative",Collections.singleton(ORIGIN),(v,msg,origin,main,proxy)->{
                if(!main || !trusted(Uri.parse(v.getUrl()==null?"":v.getUrl())) || !ORIGIN.equals(origin.toString()))return;
                try {
                    JSONObject req=new JSONObject(msg.getData());
                    String id=req.optString("id"), action=req.optString("action");
                    if (!id.matches("[0-9a-fA-F-]{36}"))return;
                    if ("stop".equals(action)&&id.equals(active)){cancel();return;}
                    if (!"start".equals(action))return;
                    if (active!=null || permissionUiPending) {
                        proxy.postMessage(new JSONObject().put("id",id).put("type","error").put("message","Another listening session is active.").toString());return;
                    }
                    // Explicit tap, with platform consent where needed. No background initiation.
                    if (!hasWindowFocus()) {
                        proxy.postMessage(new JSONObject().put("id",id).put("type","error").put("message","Bring LIVY Listen to the foreground and try again.").toString());return;
                    }
                    active=id;reply=proxy;starting=true;
                    if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                        permissionUiPending=true;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},10);
                    } else chooseCapture();
                }catch(Exception e){sendError("Could not start audio input.");}
            });
        } else Toast.makeText(this,"Update Android System WebView to use LIVY Listen.",Toast.LENGTH_LONG).show();
        web.loadUrl(START);
    }
    private boolean trusted(Uri u){return "https".equals(u.getScheme())&&"nildaproduction.github.io".equals(u.getHost())&&u.getPort()==-1&&(PATH.equals(u.getPath())||(PATH+"index.html").equals(u.getPath()));}
    private void chooseCapture(){
        if(active==null)return;
        AudioManager audio=(AudioManager)getSystemService(AUDIO_SERVICE);
        if(audio!=null&&audio.isMusicActive()){
            try {
                permissionUiPending=true;
                MediaProjectionManager projection=(MediaProjectionManager)getSystemService(MEDIA_PROJECTION_SERVICE);
                startActivityForResult(projection.createScreenCaptureIntent(),20);
                return;
            }catch(Exception ignored){permissionUiPending=false;}
        }
        startCapture(null);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==10){permissionUiPending=false;if(active!=null){if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)chooseCapture();else sendError("Allow audio recording to identify music.");}}
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==20){permissionUiPending=false;if(active!=null)startCapture(result==RESULT_OK?data:null);}
    }
    private void startCapture(Intent projectionData){
        if(active==null)return;
        final String id=active; starting=false;
        ListenService.callback=(type,value)->runOnUiThread(()->{
            if(!id.equals(active)||reply==null)return;
            try{
                JSONObject event=new JSONObject().put("id",id).put("type",type);
                if("clip".equals(type))event.put("wav",value);
                if("error".equals(type))event.put("message",value);
                reply.postMessage(event.toString());
                if("done".equals(type)||"error".equals(type)){active=null;reply=null;ListenService.callback=null;}
            }catch(Exception e){cancel();}
        });
        Intent service=new Intent(this,ListenService.class).putExtra("id",id);
        if(projectionData!=null)service.putExtra("projection",projectionData);
        try{startForegroundService(service);}catch(Exception e){sendError("Unable to start audio capture. Open LIVY and try again.");}
    }
    private void sendError(String message){
        if(active!=null&&reply!=null)try{reply.postMessage(new JSONObject().put("id",active).put("type","error").put("message",message).toString());}catch(Exception ignored){}
        cancel();
    }
    private void cancel(){
        active=null;reply=null;starting=false;ListenService.callback=null;
        stopService(new Intent(this,ListenService.class));
    }
    @Override protected void onDestroy(){cancel();if(web!=null)web.destroy();super.onDestroy();}
}
