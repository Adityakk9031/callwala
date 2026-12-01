// Save the recording to the phone, and share a view as an image.
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Legacy from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

function guessExt(url: string) {
  const m = /\.(ogg|opus|mp3|wav|m4a|webm)(\?|$)/i.exec(url);
  return (m?.[1] ?? 'ogg').toLowerCase();
}
const MIME: Record<string, string> = { ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', webm: 'audio/webm' };

/**
 * Downloads the recording, then on Android asks the user for a folder (e.g. Downloads) and writes it there.
 * Falls back to the share sheet. Returns a human-readable result.
 */
export async function saveRecording(url: string, baseName: string): Promise<string> {
  const ext = guessExt(url);
  if (Platform.OS === 'web') {
    globalThis.open?.(url, '_blank');
    return 'Opened the recording in a new tab.';
  }
  const dest = new File(Paths.cache, `${baseName}.${ext}`);
  if (dest.exists) dest.delete();
  const file = await File.downloadFileAsync(url, dest);

  if (Platform.OS === 'android') {
    const SAF = Legacy.StorageAccessFramework;
    const perm = await SAF.requestDirectoryPermissionsAsync();
    if (perm.granted) {
      const target = await SAF.createFileAsync(perm.directoryUri, baseName, MIME[ext] ?? 'audio/ogg');
      const b64 = await Legacy.readAsStringAsync(file.uri, { encoding: Legacy.EncodingType.Base64 });
      await Legacy.writeAsStringAsync(target, b64, { encoding: Legacy.EncodingType.Base64 });
      return 'Saved to the folder you picked.';
    }
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: MIME[ext] ?? 'audio/ogg', dialogTitle: 'Save recording' });
    return 'Choose where to save it.';
  }
  return `Saved in app storage: ${file.uri}`;
}

export async function shareViewAsImage(ref: any) {
  if (Platform.OS === 'web') throw new Error('Sharing as image works in the Android app.');
  const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile' });
  await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share call result' });
}
