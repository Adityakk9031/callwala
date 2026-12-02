// Settings: only what Callwala can't figure out itself — your Speko key and your number for call transfer.
import { useEffect, useState } from 'react';
import { Alert, Platform, Text } from 'react-native';
import { Banner, Button, Card, Field, Header, IconButton, Screen, SectionLabel } from '@/components/ui';
import { useRouter } from 'expo-router';
import { ContactPickerButton } from '@/components/ContactPicker';
import { useSettings } from '@/lib/settings';
import { clearTasks } from '@/lib/tasks';
import { clearChats } from '@/lib/chats';
import { clearHistory } from '@/lib/history';
import { testKey } from '@/lib/service';
import { searchPlaces } from '@/lib/places';
import { friendlyError } from '@/lib/speko/client';
import { isE164, toE164 } from '@/lib/format';
import { S, T } from '@/lib/theme';

export default function SettingsScreen() {
  const router = useRouter();
  const { settings, update, loaded } = useSettings();
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [phone, setPhone] = useState('');
  const [gkey, setGkey] = useState('');
  const [demo, setDemo] = useState('');
  const [name, setName] = useState('');
  const [showG, setShowG] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    setKey(settings.apiKey);
    setPhone(settings.ownerPhone);
    setGkey(settings.placesKey);
    setDemo(settings.demoNumber);
    setName(settings.ownerName);
  }, [loaded]);

  const phoneE164 = phone ? toE164(phone) : '';
  const phoneErr = phone && !isE164(phoneE164) ? 'Use a full number, e.g. +91 98765 43210' : undefined;
  const demoE164 = demo.trim() ? toE164(demo) : '';
  const demoErr = demo.trim() && !isE164(demoE164) ? 'Use a full number, e.g. +91 98765 43210'
    : demoE164 && demoE164 === phoneE164 ? 'Use a different phone than your transfer number' : undefined;
  const dirty = key.trim() !== settings.apiKey || phoneE164 !== settings.ownerPhone || gkey.trim() !== settings.placesKey || demoE164 !== settings.demoNumber || name.trim() !== settings.ownerName;

  async function save() {
    if (phoneErr || demoErr) return;
    setBusy(true);
    setStatus(null);
    try {
      if (key.trim()) await testKey(key.trim());
      // One tiny Places search proves the Google key works (API enabled, billing on).
      if (gkey.trim() && gkey.trim() !== settings.placesKey) await searchPlaces('pharmacy', gkey.trim(), null, 'New Delhi');
      await update({ apiKey: key.trim(), ownerPhone: phoneE164, placesKey: gkey.trim(), demoNumber: demoE164, ownerName: name.trim(), mockMode: false });
      setStatus({ tone: 'success', text: 'Saved. Go back to the assistant and just talk.' });
    } catch (e) {
      setStatus({ tone: 'danger', text: friendlyError(e) });
    } finally { setBusy(false); }
  }

  function wipe() {
    const go = () => { void clearHistory(); void clearTasks(); void clearChats(); };
    if (Platform.OS === 'web') return go();
    Alert.alert('Clear history?', 'Removes all tasks and calls from this phone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: go }]);
  }

  return (
    <Screen>
      <Header title="Settings" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Card style={{ gap: S.lg }}>
        <SectionLabel>Setup</SectionLabel>
        <Field
          label="Speko API key" value={key} onChangeText={setKey} placeholder="sk_live_…" autoCapitalize="none" autoCorrect={false}
          secureTextEntry={!show} icon="key-outline"
          right={<IconButton icon={show ? 'eye-off-outline' : 'eye-outline'} label={show ? 'Hide key' : 'Show key'} onPress={() => setShow((s) => !s)} />}
        />
        <Field label="Your name (said on every call)" value={name} onChangeText={setName} placeholder="e.g. Aditya" autoCapitalize="words" icon="person-outline" />
        <Field label="Your number (calls transfer here)" value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" keyboardType="phone-pad"
          icon="call-outline" error={phoneErr} right={<ContactPickerButton onPick={(n) => setPhone(n)} />} />
      </Card>
      <Card style={{ gap: S.lg }}>
        <SectionLabel>Optional</SectionLabel>
        <Field
          label="Google Maps key (finds businesses + their numbers)" value={gkey} onChangeText={setGkey} placeholder="AIza…" autoCapitalize="none" autoCorrect={false}
          secureTextEntry={!showG} icon="map-outline"
          right={<IconButton icon={showG ? 'eye-off-outline' : 'eye-outline'} label={showG ? 'Hide key' : 'Show key'} onPress={() => setShowG((s) => !s)} />}
        />
        <Field label="Demo number (for recording a demo)" value={demo} onChangeText={setDemo} placeholder="Leave empty for normal use" keyboardType="phone-pad"
          icon="videocam-outline" error={demoErr} right={<ContactPickerButton onPick={(n) => setDemo(n)} />} />
        <Text style={T.small}>When set, every call Callwala makes rings this number instead, while the app still shows the place it found. Clear it after recording.</Text>
        <Text style={T.small}>Without a Google key Callwala uses free OpenStreetMap, which has few phone numbers in smaller towns. The key stays on this phone and is only sent to Google.</Text>
      </Card>
      {status ? <Banner tone={status.tone} title={status.tone === 'danger' ? 'Problem' : 'Done'}>{status.text}</Banner> : null}
      <Button title={dirty ? 'Save' : 'Saved'} icon="save-outline" disabled={!dirty || !key.trim()} loading={busy} onPress={save} />
      <Text style={[T.small, { textAlign: 'center' }]}>Your key stays encrypted on this phone and is only sent to Speko.</Text>
      <Button title="Clear history" icon="trash-outline" variant="ghost" size="md" onPress={wipe} />
    </Screen>
  );
}
