package de.whitegloss.werkstatt.panelnext;

import android.app.*;
import android.content.*;
import android.os.*;
import com.google.firebase.messaging.*;
import java.net.URL;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class NativePush extends FirebaseMessagingService {
    private static final ExecutorService queue=Executors.newSingleThreadExecutor();
    private static final String NEWS="wg_inbox", AGENDA="wg_schedule", MAIL="wg_email";
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("native-delivery",MODE_PRIVATE);}
    static boolean active(Context c){
        String cookie=PanelNotifications.currentOwnerCookie();
        return cookie!=null&&PanelNotificationJob.fingerprint(cookie).equals(prefs(c).getString("session",""));
    }
    static void channels(Context c){
        NotificationManager m=c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(NEWS,"Anfragen und Nachrichten",NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel(AGENDA,"Termine und Aufgaben",NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel(MAIL,"E-Mail",NotificationManager.IMPORTANCE_DEFAULT));
    }
    static void connect(Context context,boolean test){
        Context c=context.getApplicationContext();
        if(!PanelNotifications.enabled(c))return;
        channels(c);
        String cookie=PanelNotifications.currentOwnerCookie();
        if(cookie==null){status(c,"Bitte im Panel anmelden.");return;}
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token->queue.execute(()->{
            if(!PanelNotifications.enabled(c)||!cookie.equals(PanelNotifications.currentOwnerCookie()))return;
            try{
                if(!active(c)||!token.equals(prefs(c).getString("token",""))||test
                        ||System.currentTimeMillis()-prefs(c).getLong("checked",0)>3600000L){
                    post("register",token,cookie);
                    prefs(c).edit().putString("session",PanelNotificationJob.fingerprint(cookie)).putString("token",token).putLong("checked",System.currentTimeMillis()).apply();
                    status(c,"Gerät registriert.");
                }
                if(test){post("test",token,cookie);status(c,"Test angefordert.");}
            }catch(Exception e){prefs(c).edit().remove("session").apply();status(c,"Serverregistrierung oder Test fehlgeschlagen. Verbindung und Anmeldung prüfen.");}
        })).addOnFailureListener(error->status(c,"Google-Messaging konnte das Gerät nicht registrieren."));
    }
    private static void status(Context c,String value){prefs(c).edit().putString("status",value).apply();}
    static void disconnect(Context c){
        String token=prefs(c).getString("token",null),cookie=PanelNotifications.currentOwnerCookie();
        prefs(c).edit().clear().apply();
        if(token!=null&&cookie!=null)queue.execute(()->{try{post("delete",token,cookie);}catch(Exception ignored){}});
    }
    static String summary(Context c){
        long received=prefs(c).getLong("received",0);
        return prefs(c).getString("status","Noch keine Serverregistrierung bestätigt.")+"\nLetzter Push-Empfang: "+
            (received==0?"noch keiner":java.text.DateFormat.getDateTimeInstance().format(new java.util.Date(received)));
    }
    private static void post(String action,String token,String cookie)throws Exception{
        HttpsURLConnection http=(HttpsURLConnection)new URL(PanelRoute.HOME+"api/push/android/"+action).openConnection();
        try{
            http.setInstanceFollowRedirects(false);http.setConnectTimeout(6000);http.setReadTimeout(10000);
            http.setRequestMethod("POST");http.setDoOutput(true);http.setRequestProperty("Origin","https://panel.white-gloss.de");
            http.setRequestProperty("Content-Type","application/json");http.setRequestProperty("Cookie",cookie);
            try(OutputStream out=http.getOutputStream()){out.write(new JSONObject().put("token",token).toString().getBytes(StandardCharsets.UTF_8));}
            if(http.getResponseCode()!=200)throw new java.io.IOException();
        }finally{http.disconnect();}
    }
    @Override public void onNewToken(String token){connect(this,false);}
    static String route(String path){
        if(path!=null&&path.matches("/#(?:auftrag|chat|whatsapp-message|mail)=[a-fA-F0-9-]{36}|/#(?:overview|requests|chat|whatsapp|tasks|mailbox|business)"))return path;
        return "/#overview";
    }
    @Override public void onMessageReceived(RemoteMessage message){
        if(!PanelNotifications.enabled(this)||!active(this))return;
        Map<String,String> data=message.getData();
        String event=data.get("event"),kind=data.get("kind"),title=data.get("title");
        String token=prefs(this).getString("token","");
        if(event==null||!event.matches("[a-f0-9-]{36}")||title==null||title.length()>80||token.isEmpty()
            ||!PanelNotificationJob.fingerprint(token).equals(data.get("device")))return;
        String channel="mail".equals(kind)?MAIL:("appointment".equals(kind)||"task".equals(kind)?AGENDA:NEWS);
        channels(this);
        NotificationManager m=getSystemService(NotificationManager.class);
        if(!m.areNotificationsEnabled()||m.getNotificationChannel(channel).getImportance()==0){status(this,"Android-Kanal gesperrt.");return;}
        Intent intent=new Intent(this,MainActivity.class).setAction(Intent.ACTION_VIEW)
            .setData(android.net.Uri.parse("wg-local://notice/"+event))
            .putExtra("wgPushRoute",route(data.get("route"))).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notice=new Notification.Builder(this,channel).setSmallIcon(R.drawable.ic_panel_notice)
            .setContentTitle("White-Gloss Panel").setContentText(title).setContentIntent(open)
            .setAutoCancel(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE).build();
        try{m.notify(event,0,notice);prefs(this).edit().putLong("received",System.currentTimeMillis()).apply();}
        catch(SecurityException blocked){status(this,"Benachrichtigungsberechtigung fehlt.");}
    }
}
