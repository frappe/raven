package raven.thecommit.company;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.getcapacitor.JSObject;
import org.json.JSONException;

/** Posts a notification the page asked for at a later time (RavenShell.showNotification with `at`). */
public class ScheduledNotification extends BroadcastReceiver {
    private static final String OPTIONS = "options";

    /**
     * Inexact on purpose: an exact alarm needs a permission the person grants in Settings. A restart
     * drops the alarm; the page schedules again on every launch in December.
     */
    static void schedule(Context context, JSObject options) {
        Intent intent = new Intent(context, ScheduledNotification.class).putExtra(OPTIONS, options.toString());
        // The tag picks the request code, so scheduling the same tag again replaces the earlier alarm.
        int requestCode = options.optString("tag").hashCode();
        PendingIntent pending = PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, options.optLong("at"), pending);
    }

    /** Withdraws the alarm scheduled for `tag`, if one is waiting. */
    static void cancel(Context context, String tag) {
        Intent intent = new Intent(context, ScheduledNotification.class);
        PendingIntent pending = PendingIntent.getBroadcast(context, tag.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE);
        if (pending != null) context.getSystemService(AlarmManager.class).cancel(pending);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        PendingResult result = goAsync();
        // Own thread: posting downloads the picture, which the main thread must not do.
        new Thread(() -> {
            try {
                ConversationNotification.post(context, new JSObject(intent.getStringExtra(OPTIONS)));
            } catch (JSONException ignored) {
                // Options this class wrote itself; nothing to post if they cannot be read.
            } finally {
                result.finish();
            }
        }).start();
    }
}
