package expo.modules.callwalajobs

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService

/** The scheduled time has come: start the job service (allowed from an exact alarm). */
class JobAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra("id") ?: "alarm"
    JobScheduler.forget(context, id)
    HeadlessJsTaskService.acquireWakeLockNow(context)
    JobScheduler.startService(context, id)
  }
}
