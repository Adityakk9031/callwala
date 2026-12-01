package expo.modules.callwalajobs

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat

/** Exact alarms (persisted so they survive a reboot) that start [CallwalaJobService]. */
object JobScheduler {
  private const val TAG = "CallwalaJobs"
  private const val PREFS = "callwala_jobs"
  const val ACTION_RUN = "expo.modules.callwalajobs.RUN"

  fun canExact(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    return am.canScheduleExactAlarms()
  }

  private fun pending(ctx: Context, id: String): PendingIntent {
    val i = Intent(ctx, JobAlarmReceiver::class.java).setAction(ACTION_RUN).putExtra("id", id)
    return PendingIntent.getBroadcast(ctx, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  fun schedule(ctx: Context, id: String, atMs: Long) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(id, atMs).apply()
    setAlarm(ctx, id, atMs)
  }

  private fun setAlarm(ctx: Context, id: String, atMs: Long) {
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val at = maxOf(atMs, System.currentTimeMillis() + 1000)
    try {
      if (canExact(ctx)) {
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(ctx, id))
      } else {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(ctx, id))
      }
    } catch (e: Exception) {
      Log.w(TAG, "exact alarm failed, using inexact", e)
      try {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(ctx, id))
      } catch (e2: Exception) {
        Log.w(TAG, "alarm not set", e2)
      }
    }
  }

  fun cancel(ctx: Context, id: String) {
    forget(ctx, id)
    val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    am.cancel(pending(ctx, id))
  }

  fun forget(ctx: Context, id: String) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(id).apply()
  }

  /** After a reboot or an app update: put every pending alarm back. */
  fun rescheduleAll(ctx: Context) {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    for ((id, v) in prefs.all) {
      val at = (v as? Long) ?: continue
      setAlarm(ctx, id, at)
    }
  }

  fun startService(ctx: Context, id: String) {
    val i = Intent(ctx, CallwalaJobService::class.java).putExtra("id", id)
    try {
      ContextCompat.startForegroundService(ctx, i)
    } catch (e: Exception) {
      // Android may refuse a background start. WorkManager and the reminder notification are the fallback.
      Log.w(TAG, "could not start job service", e)
    }
  }
}
