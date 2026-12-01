package expo.modules.callwalajobs

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs the JS job queue (headless task "CallwalaJobs") as a foreground service, so a call you
 * scheduled goes out on time and its report gets written even when the app is closed.
 */
class CallwalaJobService : HeadlessJsTaskService() {
  private val channelId = "callwala_jobs"
  private val notificationId = 4711

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      val n = buildNotification()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(notificationId, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(notificationId, n)
      }
    } catch (e: Exception) {
      // Not allowed to go foreground right now: still run the task while the process is alive.
    }
    return super.onStartCommand(intent, flags, startId)
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val extras = intent?.extras ?: Bundle()
    // Up to 20 minutes: each call is capped at 3 minutes, plus the report.
    return HeadlessJsTaskConfig("CallwalaJobs", Arguments.fromBundle(extras), 20 * 60_000L, true)
  }

  override fun onDestroy() {
    try {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } catch (e: Exception) {
    }
    super.onDestroy()
  }

  private fun buildNotification(): Notification {
    val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
      nm.createNotificationChannel(NotificationChannel(channelId, "Scheduled calls", NotificationManager.IMPORTANCE_LOW))
    }
    var icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    if (icon == 0) icon = applicationInfo.icon
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val content = launch?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, channelId)
      .setSmallIcon(icon)
      .setContentTitle("Callwala is working")
      .setContentText("Placing your scheduled call and writing the report…")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(content)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build()
  }
}
