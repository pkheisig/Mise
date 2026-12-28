package dev.pkheisig.mise;

import android.app.PendingIntent;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.*;
import android.content.pm.*;
import android.os.Build;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import org.json.JSONObject;

public final class Updates extends BroadcastReceiver {
    static final int NOTICE=8;
    private static final String STATUS = "dev.pkheisig.mise.INSTALL_STATUS";
    private static final String PENDING = "install";
    static int version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(),0).versionCode; }
        catch (PackageManager.NameNotFoundException e) { throw new IllegalStateException(e); }
    }

    private static void download(String file,OutputStream out,int limit) throws IOException {
        HttpURLConnection conn=(HttpURLConnection)new URL(MainActivity.SITE+"/android/"+file).openConnection();
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(20000);
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        try {
            if (conn.getResponseCode()!=200) throw new IOException();
            try(InputStream in=conn.getInputStream()) {
                byte[] buffer=new byte[16384];
                for(int n;(n=in.read(buffer))!=-1;) {
                    if ((limit-=n)<0) throw new IOException();
                    out.write(buffer,0,n);
                }
            }
        } finally { conn.disconnect(); }
    }

    static synchronized void install(MainActivity activity) throws Exception {
        ByteArrayOutputStream meta=new ByteArrayOutputStream();
        download("latest.json",meta,8192);
        JSONObject release=new JSONObject(meta.toString("UTF-8"));
        int target=release.getInt("versionCode");
        if (target<=version(activity)) {
            activity.runOnUiThread(()->activity.message("Mise is up to date"));
            return;
        }
        File file=File.createTempFile("update-",".apk",activity.getCacheDir());
        try {
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            try(OutputStream out=new java.security.DigestOutputStream(new FileOutputStream(file),hash)) {
                download("mise.apk?v="+target,out,24*1024*1024);
            }
            StringBuilder digest=new StringBuilder();
            for(byte b:hash.digest()) digest.append(String.format("%02x",b&255));
            if (!digest.toString().equals(release.getString("sha256"))) throw new SecurityException();
            String pkg=activity.getPackageName();
            PackageManager pm=activity.getPackageManager();
            PackageInfo app=pm.getPackageInfo(pkg,PackageManager.GET_SIGNATURES);
            PackageInfo next=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNATURES);
            if (next==null || !pkg.equals(next.packageName) || next.versionCode!=target
                || app.signatures==null || app.signatures.length!=1 || !Arrays.equals(app.signatures,next.signatures))
                throw new SecurityException();

            PackageInstaller pi=pm.getPackageInstaller();
            PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(pkg);
            params.setSize(file.length());
            if(Build.VERSION.SDK_INT>=31)
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            int id=pi.createSession(params);
            try(PackageInstaller.Session session=pi.openSession(id)) {
                try(InputStream in=new FileInputStream(file);OutputStream out=session.openWrite("base.apk",0,file.length())) {
                    byte[] buf=new byte[16384];
                    for(int n;(n=in.read(buf))!=-1;) out.write(buf,0,n);
                    session.fsync(out);
                }
                Intent result=new Intent(activity,Updates.class).setAction(STATUS);
                PendingIntent callback=PendingIntent.getBroadcast(activity,id,result,PendingIntent.FLAG_UPDATE_CURRENT |
                    (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
                if(activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) throw new IOException();
                activity.getSharedPreferences(PENDING,0).edit().putInt("version",target)
                    .putLong("until",System.currentTimeMillis()+180000).commit();
                session.commit(callback.getIntentSender());
            } catch (Exception e) {
                pi.abandonSession(id);
                throw e;
            }
        } finally { file.delete(); }
    }

    @Override public void onReceive(Context c,Intent intent) {
        SharedPreferences prefs=c.getSharedPreferences(PENDING,0);
        if (STATUS.equals(intent.getAction())) {
            int status=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
            if (status==PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent prompt=intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (prompt!=null) c.startActivity(prompt.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            if (status!=PackageInstaller.STATUS_SUCCESS) {
                prefs.edit().clear().apply();
                Toast.makeText(c,"Update not installed",Toast.LENGTH_SHORT).show();
                return;
            }
        } else if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
        if (prefs.getInt("version",-1)==version(c) && prefs.getLong("until",0)>System.currentTimeMillis()) {
            prefs.edit().clear().commit();
            Intent open=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
            // Android can restrict launches from a replacement broadcast. Keep a direct
            // user-initiated way back into Mise even when the OS declines that launch.
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            if (manager.areNotificationsEnabled()) {
                manager.createNotificationChannel(new NotificationChannel("updates","App updates",NotificationManager.IMPORTANCE_HIGH));
                PendingIntent tap=PendingIntent.getActivity(c,NOTICE,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                Notification note=new Notification.Builder(c,"updates").setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("Mise updated").setContentText("Open Mise").setContentIntent(tap)
                    .setAutoCancel(true).setTimeoutAfter(3600000).build();
                manager.notify(NOTICE,note);
            }
            c.startActivity(open);
        }
    }
}
