import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Button, Card, Field, Pill, Screen, Segmented, tap } from '@/components/ui';
import { ContactPickerButton } from '@/components/ContactPicker';
import { DEFAULT_CALL_TO, useSettings } from '@/lib/settings';
import { setDraft } from '@/lib/draft';
import { isE164, maskPhone, toE164 } from '@/lib/format';
import { LANGUAGES, LANG_KEYS, firstMessageFor, suggestLanguage } from '@/lib/speko/agent';
import type { LangKey } from '@/lib/speko/types';
import { C, GRAD, R, S, T } from '@/lib/theme';

const EXAMPLES: { label: string; icon: keyof typeof Ionicons.glyphMap; task: string; flex: string }[] = [
  { label: 'Book a table', icon: 'restaurant-outline', task: 'Book a table for 4 people today at 8pm.', flex: '7:30–9pm is fine, indoor preferred' },
  { label: 'Doctor slot', icon: 'medkit-outline', task: "Ask if Dr. Sharma has an appointment slot tomorrow morning and book the earliest one.", flex: 'Any time 9am–12pm' },
  { label: 'Order status', icon: 'cube-outline', task: 'Ask when my order #4821 will be delivered.', flex: '' },
  { label: 'Shop hours', icon: 'storefront-outline', task: 'Ask what time the shop closes today and whether they have the iPhone 17 in stock.', flex: '' },
];

export default function NewCall() {
  const router = useRouter();
  const { settings, update, loaded } = useSettings();
  const [task, setTask] = useState('');
  const [flex, setFlex] = useState('');
  const [phone, setPhoneState] = useState(DEFAULT_CALL_TO);
  const [toName, setToName] = useState<string | undefined>();
  const setPhone = (v: string) => { setPhoneState(v); setToName(undefined); };
  const [lang, setLangState] = useState<LangKey>(() => suggestLanguage(toE164(DEFAULT_CALL_TO))?.lang ?? 'en');
  const [langTouched, setLangTouched] = useState(false);
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => { if (loaded && !name) setName(settings.ownerName); }, [loaded]);

  const to = toE164(phone);
  const suggested = suggestLanguage(to);

  // Auto-suggest the language from the country code until the user picks one themselves.
  useEffect(() => {
    if (!langTouched && suggested && suggested.lang !== lang) setLangState(suggested.lang);
  }, [to]);
  const setLang = (l: LangKey) => { setLangTouched(true); setLangState(l); };
  const takeOver = settings.ownerPhone && isE164(settings.ownerPhone) && settings.ownerPhone !== to;

  function review() {
    const e: Record<string, string> = {};
    if (task.trim().length < 8) e.task = 'Describe the task in a sentence.';
    if (!isE164(to)) e.phone = 'Enter a valid number, e.g. +91 98765 43210';
    if (!name.trim()) e.name = 'The agent says who it is calling for.';
    setErrors(e);
    if (Object.keys(e).length) return;
    if (name.trim() !== settings.ownerName) void update({ ownerName: name.trim() });
    setDraft({ task: task.trim(), flexibility: flex.trim() || undefined, to, toName, language: lang, ownerName: name.trim() });
    router.push('/confirm');
  }

  return (
    <Screen edges={[]}>
      <View style={{ marginTop: S.sm }}>
        <Text style={T.h1}>Call one number</Text>
        <Text style={[T.body, { marginTop: 8 }]}>Type the task and number yourself. Faster: just tell the assistant what you need.</Text>
      </View>

      {!settings.mockMode && !settings.apiKey ? (
        <Banner tone="warn" title="Add your Speko API key">Go to Settings to add a key, or turn on Mock mode to try Callwala for free.</Banner>
      ) : null}

      {/* Quick examples */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -S.lg }} contentInset={{ left: S.lg }}>
        <View style={{ width: S.lg - 8 }} />
        {EXAMPLES.map((ex) => (
          <Pressable key={ex.label} onPress={() => { tap(); setTask(ex.task); setFlex(ex.flex); }}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: R.pill, borderWidth: 1, borderColor: C.border, backgroundColor: pressed ? C.surface2 : C.surface }]}>
            <Ionicons name={ex.icon} size={15} color={C.accent2} />
            <Text style={{ color: C.textDim, fontWeight: '600', fontSize: 13.5 }}>{ex.label}</Text>
          </Pressable>
        ))}
        <View style={{ width: S.lg - 8 }} />
      </ScrollView>

      <Card style={{ gap: S.lg }}>
        <Field label="Task" placeholder="e.g. Book a table for 4 at 8pm today" value={task} onChangeText={setTask} multiline error={errors.task} icon="sparkles-outline" maxLength={600} />
        <Field label="Flexibility (optional)" placeholder="e.g. 7:30–9pm ok, max ₹2000, indoor preferred" value={flex} onChangeText={setFlex}
          hint="Limits the agent can decide within. Outside them, it hands the call to you." icon="options-outline" maxLength={300} />
      </Card>

      <Card style={{ gap: S.lg }}>
        <Field label="Phone number to call" placeholder="+91 98765 43210" value={phone} onChangeText={setPhone} keyboardType="phone-pad"
          autoComplete="tel" error={errors.phone} icon="keypad-outline"
          hint={toName ? `Calling ${toName}` : undefined}
          right={<ContactPickerButton onPick={(n, nm) => { setPhoneState(n); setToName(nm); }} />} />
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={T.label}>Language</Text>
            {suggested ? (
              <Text style={[T.small, { fontSize: 12, color: suggested.lang === lang ? C.accent2 : C.muted }]}>
                {suggested.lang === lang ? `✦ Suggested for ${suggested.prefix}` : `Suggested for ${suggested.prefix}: ${LANGUAGES[suggested.lang].name}`}
              </Text>
            ) : null}
          </View>
          <Segmented<LangKey>
            value={lang} onChange={setLang}
            options={LANG_KEYS.map((k) => ({ value: k, label: LANGUAGES[k].name, sub: k === 'en' ? undefined : LANGUAGES[k].native }))}
          />
          <Text style={[T.small, { fontSize: 12 }]}>The agent speaks only this language. If they answer in another one, it apologises and ends the call.</Text>
        </View>
        <Field label="Your name" placeholder="Aditya" value={name} onChangeText={setName} autoCapitalize="words" error={errors.name}
          hint={`The agent opens: "${firstMessageFor(lang, name.trim() || '…')}"`} icon="person-outline" />
      </Card>

      <Pressable onPress={() => router.push('/settings')}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: 14 }}>
          <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: takeOver ? 'rgba(251,191,36,0.14)' : C.surface2 }}>
            <Ionicons name="hand-left" size={18} color={takeOver ? C.warn : C.muted} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={T.h3}>Take over {takeOver ? 'is on' : 'is off'}</Text>
            <Text style={[T.small, { marginTop: 2 }]}>
              {takeOver ? `If they need you, I'll ring ${maskPhone(settings.ownerPhone)} and brief you first.` : 'Add your phone number in Settings so I can hand the call to you when needed.'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.faint} />
        </Card>
      </Pressable>

      <Button title="Review call" icon="arrow-forward" onPress={review} />
      <Text style={[T.small, { textAlign: 'center' }]}>
        Nothing is dialed until you confirm on the next screen.
      </Text>
    </Screen>
  );
}
