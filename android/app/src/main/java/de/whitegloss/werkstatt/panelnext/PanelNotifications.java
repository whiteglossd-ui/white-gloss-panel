package de.whitegloss.werkstatt.panelnext;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

import java.util.ArrayList;
import java.util.List;

final class PanelNotifications {
    private static final String CHANNEL = "panel-changes";
    private static final String PREFS = "panel-notifications";
    private static final int NOTICE_ID = 6240;
    private static final int PERIODIC_JOB = 6241, INITIAL_JOB = 6242;
    private static final long CHECK_INTERVAL_MS = 15 * 60 * 1000L;
    private static boolean foreground;

    private PanelNotifications() {}

    static boolean enabled(Context context) { return prefs(context).getBoolean("enabled", false); }

    static boolean allowed(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(CHANNEL);
        return manager != null && manager.areNotificationsEnabled()
            && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static void ensureChannel(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Panel-Änderungen", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Hinweise auf Änderungen im angemeldeten White-Gloss-Panel");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }

    static boolean setEnabled(Context context, boolean enabled) {
        SharedPreferences preferences = prefs(context);
        if (preferences.getBoolean("enabled", false) != enabled) {
            preferences.edit().clear().putBoolean("enabled", enabled).apply();
        }
        if (enabled) {
            ensureChannel(context);
            if (sync(context)) return true;
            preferences.edit().clear().putBoolean("enabled", false).apply();
        }
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler != null) {
            scheduler.cancel(PERIODIC_JOB);
            scheduler.cancel(INITIAL_JOB);
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(NOTICE_ID);
        return !enabled;
    }

    static void setForeground(boolean visible) { foreground = visible; }

    static boolean sync(Context context) {
        if (!enabled(context) || !allowed(context)) return false;
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return false;
        ComponentName service = new ComponentName(context, PanelNotificationJob.class);
        try {
            if (scheduler.getPendingJob(PERIODIC_JOB) == null) {
                JobInfo periodic = new JobInfo.Builder(PERIODIC_JOB, service)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                    .setPeriodic(CHECK_INTERVAL_MS).build();
                if (scheduler.schedule(periodic) != JobScheduler.RESULT_SUCCESS) return false;
            }
            String cookie = currentOwnerCookie();
            if (cookie != null && !PanelNotificationJob.fingerprint(cookie).equals(prefs(context).getString("session", ""))
                && scheduler.getPendingJob(INITIAL_JOB) == null) {
                scheduler.schedule(new JobInfo.Builder(INITIAL_JOB, service)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(500).build());
            }
            return true;
        } catch (IllegalStateException | IllegalArgumentException | SecurityException limitation) {
            return false;
        }
    }

    static String currentOwnerCookie() {
        try { return PanelChanges.ownerCookie(CookieManager.getInstance().getCookie(PanelRoute.HOME)); }
        catch (RuntimeException unavailable) { return null; }
    }

    static void resetBaseline(Context context) {
        SharedPreferences.Editor editor = prefs(context).edit().remove("epoch").remove("session");
        for (String key : PanelChanges.KEYS) editor.remove("counter." + key);
        editor.apply();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(NOTICE_ID);
    }

    static void accept(Context context, String sessionFingerprint, PanelChanges after) {
        if (!enabled(context) || !allowed(context)) return;
        SharedPreferences preferences = prefs(context);
        PanelChanges before = null;
        String previousEpoch = preferences.getString("epoch", null);
        if (previousEpoch != null && sessionFingerprint.equals(preferences.getString("session", ""))) {
            long[] counters = new long[PanelChanges.KEYS.length];
            for (int i = 0; i < counters.length; i++) counters[i] = preferences.getLong("counter." + PanelChanges.KEYS[i], -1);
            try { before = new PanelChanges(previousEpoch, counters); }
            catch (IllegalArgumentException obsolete) { /* Start a new baseline. */ }
        }
        SharedPreferences.Editor edit = preferences.edit().putString("epoch", after.epoch).putString("session", sessionFingerprint);
        for (int i = 0; i < PanelChanges.KEYS.length; i++) edit.putLong("counter." + PanelChanges.KEYS[i], after.at(i));
        edit.apply();
        List<PanelChanges.Area> changed = PanelChanges.compare(before, after);
        if (!foreground && !NativePush.active(context) && !changed.isEmpty()) notifyChange(context, changed);
    }

    private static void notifyChange(Context context, List<PanelChanges.Area> changed) {
        PanelRoute.Destination target = changed.size() == 1 ? changed.get(0).destination : PanelRoute.Destination.START;
        List<String> names = new ArrayList<>();
        for (PanelChanges.Area area : changed) names.add(area.label);
        String detail = String.join(" · ", names);
        Intent launch = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(PanelRoute.EXTRA_DESTINATION, target.id);
        PendingIntent open = PendingIntent.getActivity(context, NOTICE_ID, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification publicVersion = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_panel_notice).setContentTitle("White-Gloss Panel").build();
        Notification notice = new Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_panel_notice)
            .setContentTitle("Änderungen im Panel").setContentText(detail)
            .setStyle(new Notification.BigTextStyle().bigText(detail)).setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(publicVersion)
            .setOnlyAlertOnce(true).setAutoCancel(true).build();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) {
            try { manager.notify(NOTICE_ID, notice); }
            catch (SecurityException permissionChanged) { /* Permission changed after the check. */ }
        }
    }

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
}
