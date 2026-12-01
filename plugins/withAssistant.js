// Expo config plugin: lets Android open Callwala as the "assist" app (long-press power / corner swipe,
// once chosen under Settings → Default apps → Digital assistant app), and adds a launcher shortcut
// "Talk to Callwala" (long-press the app icon). Both open callwala://?listen=1, which starts listening.
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const SHORTCUTS_XML = `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut android:shortcutId="talk" android:enabled="true" android:icon="@mipmap/ic_launcher"
      android:shortcutShortLabel="@string/shortcut_talk_short" android:shortcutLongLabel="@string/shortcut_talk_long">
    <intent android:action="android.intent.action.VIEW" android:data="callwala://?listen=1" />
  </shortcut>
</shortcuts>
`;

function withAssistIntent(config) {
  return withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    activity['intent-filter'] = activity['intent-filter'] || [];
    const has = (action) => activity['intent-filter'].some((f) => (f.action || []).some((a) => a.$['android:name'] === action));
    for (const action of ['android.intent.action.ASSIST', 'android.intent.action.VOICE_COMMAND']) {
      if (!has(action)) {
        activity['intent-filter'].push({
          action: [{ $: { 'android:name': action } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        });
      }
    }
    activity['meta-data'] = (activity['meta-data'] || []).filter((m) => m.$['android:name'] !== 'android.app.shortcuts');
    activity['meta-data'].push({ $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } });
    return cfg;
  });
}

function withShortcutFiles(config) {
  return withDangerousMod(config, ['android', async (cfg) => {
    const res = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
    fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
    fs.writeFileSync(path.join(res, 'xml', 'shortcuts.xml'), SHORTCUTS_XML);
    const valuesDir = path.join(res, 'values');
    fs.mkdirSync(valuesDir, { recursive: true });
    fs.writeFileSync(path.join(valuesDir, 'callwala_shortcuts.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="shortcut_talk_short">Talk to Callwala</string>\n  <string name="shortcut_talk_long">Talk to Callwala</string>\n</resources>\n');
    return cfg;
  }]);
}

module.exports = function withAssistant(config) {
  return withShortcutFiles(withAssistIntent(config));
};
