package expo.modules.callwalajobs

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS API: schedule / cancel the exact-time wake-up that runs Callwala's job queue in the background. */
class CallwalaJobsModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("CallwalaJobs")

    Function("schedule") { id: String, atMs: Double ->
      JobScheduler.schedule(context, id, atMs.toLong())
    }

    Function("cancel") { id: String ->
      JobScheduler.cancel(context, id)
    }

    Function("canScheduleExact") {
      JobScheduler.canExact(context)
    }

    /** Run the job queue now in the background service (keeps going if you leave the app). */
    Function("runNow") {
      JobScheduler.startService(context, "now")
    }

    Function("openExactAlarmSettings") {
      openExactAlarmSettings()
    }
  }

  private fun openExactAlarmSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val i = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + context.packageName))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(i)
    } catch (e: Exception) {
      // no settings screen on this device
    }
  }
}
