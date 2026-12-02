package expo.modules.callwalajobs

import android.content.Context
import android.content.Intent
import android.media.AudioManager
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

    /** True while the phone is ringing or on a call (ours or anyone's): the app must not touch audio then. */
    Function("phoneBusy") {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      am.mode == AudioManager.MODE_IN_CALL || am.mode == AudioManager.MODE_RINGTONE || am.mode == AudioManager.MODE_CALL_SCREENING
    }

    /** Undo the speakerphone flag the audio player leaves on, so it can't leak into the next phone call. */
    Function("releaseAudio") {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (am.mode == AudioManager.MODE_NORMAL) {
        @Suppress("DEPRECATION")
        am.isSpeakerphoneOn = false
      }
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
