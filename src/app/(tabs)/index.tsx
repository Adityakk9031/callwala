// The assistant: say (or type) what you need; Callwala plans it, finds who to call, asks once, and calls.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { getChat, newChatId, saveChat } from '@/lib/chats';
import { Sidebar } from '@/components/Sidebar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, Button, Card, Field, Pill, tap } from '@/components/ui';
import { testKey } from '@/lib/service';
import { friendlyError } from '@/lib/speko/client';
import { isE164, toE164 } from '@/lib/format';
import { PlaceList, TaskCard } from '@/components/task';
import { useSettings } from '@/lib/settings';
import { useVoice, yesNo, type VoiceState } from '@/lib/voice';
import { planMock, planWithLLM, type ChatTurn } from '@/lib/intent';
import { cancelTask, confirmScheduled, createTask, PlanError, startTask, taskMaxCost } from '@/lib/runner';
import { fmtIn, looksHindi, setReplyHindi, tr } from '@/lib/lang';
import { hasBackgroundRunner } from '@/lib/alarm';
import { getTask, patchTask, useTasks, type TaskRecord } from '@/lib/tasks';
import { onListenRequest, setVoiceBusy } from '@/lib/bus';
import { askNotificationPermission } from '@/lib/notify';
import { prefetchHere, withTimeout } from '@/lib/places';
import { C, GRAD, R, S, T } from '@/lib/theme';

interface Msg { id: string; role: 'user' | 'assistant'; text: string; taskId?: string; at: number }

const SUGGESTIONS = [
  { icon: 'car-sport-outline', text: 'Book a car wash at 1 pm for my car' },
  { icon: 'medkit-outline', text: 'Find a dentist open today and book the earliest slot' },
  { icon: 'restaurant-outline', text: 'Book a table for 4 at 8 pm tonight' },
  { icon: 'pricetag-outline', text: 'Ask 3 salons how much a haircut costs' },
] as const;

export default function Assistant() {
  const router = useRouter();
  const params = useLocalSearchParams<{ listen?: string; chat?: string; n?: string }>();
  const { settings, loaded, update } = useSettings();
  const tasks = useTasks();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [pendingId, setPendingIdState] = useState<string | null>(null); // task waiting for "yes"
  const [sidebar, setSidebar] = useState(false);
  const chatId = useRef(newChatId());
  const chatCreated = useRef(Date.now());
  const pendingRef = useRef<string | null>(null);
  const runRef = useRef(0); // bumped by Stop and by each new request
  const nameFor = useRef<string | null>(null); // a request waiting for "what's your name?"
  const setPendingId = (id: string | null) => { pendingRef.current = id; setPendingIdState(id); };
  const scroller = useRef<any>(null);
  const viaVoice = useRef(false);
  const hindi = useRef(false); // you're speaking Hindi/Hinglish → Callwala answers in Hindi
  const lang = settings.voiceLang;

  const voice = useVoice({ apiKey: settings.apiKey, lang, onFinal: (t) => { viaVoice.current = true; void handle(t); } });
  useEffect(() => setVoiceBusy(voice.state !== 'idle'), [voice.state]);
  // Fetch your location early, so planning never waits on GPS.
  useEffect(() => { if (loaded && !settings.mockMode) void prefetchHere(); }, [loaded, settings.mockMode]);

  // Open a saved chat (from the sidebar) or start a fresh one (every app launch / "New chat").
  useEffect(() => {
    if (params.chat) {
      void getChat(params.chat).then((c) => {
        if (!c) return;
        chatId.current = c.id;
        chatCreated.current = c.createdAt;
        setMsgs(c.messages);
        setPendingId(c.pendingTaskId ?? null);
      });
    } else {
      chatId.current = newChatId();
      chatCreated.current = Date.now();
      setMsgs([]);
      setPendingId(null);
    }
  }, [params.chat, params.n]);
  const save = (next: Msg[]) => {
    void saveChat({ id: chatId.current, title: '', createdAt: chatCreated.current, updatedAt: Date.now(), messages: next, pendingTaskId: pendingRef.current ?? undefined });
    return next;
  };
  const push = (m: Omit<Msg, 'id' | 'at'>) => setMsgs((prev) => save([...prev, { ...m, id: Math.random().toString(36).slice(2), at: Date.now() }]));

  useEffect(() => { setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 80); }, [msgs.length, voice.partial]);

  // Wake word / Assist gesture / "listen" deep link.
  const listenRef = useRef(voice.listen);
  listenRef.current = voice.listen;
  useEffect(() => onListenRequest(() => { tap(); void listenRef.current(); }), []);
  useEffect(() => {
    if (!loaded) return;
    if (params.listen === '1' || settings.autoListen) setTimeout(() => void listenRef.current(), 400);
  }, [loaded, params.listen]);

  const say = useCallback(async (text: string, thenListen = false) => {
    push({ role: 'assistant', text });
    if (settings.speakReplies && viaVoice.current) await voice.speak(text, lang);
    if (thenListen && viaVoice.current) setTimeout(() => void voice.listen(), 250);
  }, [settings.speakReplies, lang, voice]);

  function history(extra: string): ChatTurn[] {
    return [...msgs.filter((m) => !m.taskId).slice(-6).map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: extra }];
  }

  async function confirmPending(answer: 'yes' | 'no', said = '') {
    const id = pendingRef.current ?? pendingId!;
    setPendingId(null);
    let t = await getTask(id);
    // "yes, call after 5 minutes" → place it later instead of now.
    const later = answer === 'yes' && t?.status === 'awaiting_confirm' ? delayMinutes(said) : null;
    if (later && t) t = (await patchTask(id, { status: 'scheduled', scheduledFor: Date.now() + later * 60_000 })) ?? t;
    if (answer === 'yes' && t?.status === 'scheduled') {
      await askNotificationPermission();
      await confirmScheduled(id);
      const when = fmtIn(t.scheduledFor!);
      await say(hasBackgroundRunner
        ? tr(`Done. I'll call ${when} by myself — even if the app is closed — and send you the report.`, `ठीक है, ${when} मैं खुद कॉल करूँगा — ऐप बंद हो तब भी — और रिपोर्ट भेज दूँगा।`)
        : tr(`Done. I'll call ${when}. Keep Callwala open, or tap the reminder when it rings.`, `ठीक है, ${when} कॉल करूँगा। उस समय नोटिफिकेशन पर टैप करें।`));
      return;
    }
    if (answer === 'yes') {
      await askNotificationPermission();
      // Say it BEFORE dialing: the call may ring this same phone, and sound from the app during a call kills its audio.
      await say(tr("Okay, I'm calling now. I'll tell you when it's done.", 'ठीक है, कॉल शुरू कर रहा हूँ। हो जाने पर बता दूँगा।'));
      await startTask(id);
      router.push({ pathname: '/task/[id]', params: { id } });
    } else {
      await cancelTask(id);
      await say(tr('Okay, cancelled. Nothing was dialed.', 'ठीक है, रद्द कर दिया। कोई कॉल नहीं हुई।'));
    }
  }

  async function handle(textRaw: string, override?: Partial<typeof settings>, replay = false) {
    const text = textRaw.trim();
    if (!text) return;
    const cfg = { ...settings, ...override };
    const run = ++runRef.current; // Stop bumps this; a stale run quietly gives up
    const stale = () => runRef.current !== run;
    // Background noise often transcribes as "mm", "hmm", "uh" — don't treat that as a request.
    if (viaVoice.current && /^(m+|h?mm+|uh+|um+|ah+|hmm+|ok|हम्म|हम|उम्म|अ+)[.!?,]*$/i.test(text)) {
      voice.setError(tr("I didn't catch that. Tap the mic and speak again.", 'सुनाई नहीं दिया, फिर से बोलिए।'));
      return;
    }
    // Reply in the language you just used. A bare "yes/ok" keeps the language of the conversation.
    if (!/^(yes|yeah|ok|okay|sure|no|haan|ha|nahi)[.!]*$/i.test(text)) hindi.current = looksHindi(text, lang);
    setReplyHindi(hindi.current);
    if (!replay) push({ role: 'user', text });

    // Answer to "what's your name?": save it, then carry on with the request that was waiting.
    if (nameFor.current && !replay) {
      const name = nameFrom(text);
      const waiting = nameFor.current;
      nameFor.current = null;
      if (name) {
        await update({ ownerName: name });
        push({ role: 'assistant', text: tr(`Thanks, ${name}. I'll say I'm calling for you.`, `धन्यवाद ${name}, मैं बताऊँगा कि आपकी ओर से कॉल कर रहा हूँ।`) });
        return handle(waiting, { ownerName: name }, true);
      }
    }

    if (pendingRef.current) {
      const yn = yesNo(text);
      if (yn) return confirmPending(yn, text);
      setPendingId(null); // treat as a new request
    }

    if (!cfg.mockMode && !cfg.apiKey) {
      return say(tr('Add your Speko API key and your phone number above, then just talk to me.', 'ऊपर अपनी Speko API key और फ़ोन नंबर डालिए, फिर बस मुझसे बात कीजिए।'));
    }

    voice.setThinking(true);
    try {
      // Location was fetched in the background; wait at most 1.5 s for it.
      const here = cfg.mockMode ? null : await withTimeout(prefetchHere(), 1500, null);
      const intent = cfg.mockMode ? planMock(cfg, text) : await planWithLLM(cfg, history(text), here?.label);
      if (stale()) return;
      voice.setThinking(false);
      if (intent.remember && Object.keys(intent.remember).length) await update(intent.remember);

      if (intent.action === 'chat') return say(intent.reply);
      if (intent.action === 'clarify') return say(intent.question || intent.reply, true);
      // The call opens with "calling on behalf of <your name>" — ask once, then it's remembered.
      if (!(intent.remember?.ownerName || cfg.ownerName)) {
        nameFor.current = text;
        return say(tr("Before I call: what's your name? I'll tell them who I'm calling for.", 'कॉल से पहले: आपका नाम क्या है? मैं उन्हें बताऊँगा कि किसकी ओर से कॉल कर रहा हूँ।'), true);
      }
      // The model sometimes answers in the wrong language; then use a plain line in yours.
      if (/[ऀ-ॿ]/.test(intent.reply) !== hindi.current) intent.reply = tr(`Okay: ${intent.title}.`, `ठीक है: ${intent.title}।`);

      if (intent.action === 'find_and_call' && intent.searchQuery) {
        push({ role: 'assistant', text: tr(`Looking for ${intent.searchQuery} near you…`, `आपके पास ${intent.searchQuery} ढूँढ रहा हूँ…`) });
      }
      voice.setThinking(true);
      const near = intent.action === 'find_and_call' && !cfg.mockMode ? (here ?? (await withTimeout(prefetchHere(), 8000, null))) : null;
      if (stale()) return;
      const task = await createTask(intent, { ...cfg, ...(intent.remember ?? {}) }, text, near);
      if (stale()) { await cancelTask(task.id); return; }
      await patchTask(task.id, { chatId: chatId.current });
      voice.setThinking(false);
      push({ role: 'assistant', text: intent.reply, taskId: task.id });

      if (task.status === 'scheduled') {
        const when = fmtIn(task.scheduledFor!);
        const who = task.candidates.slice(0, task.maxCalls).map((c) => c.name).join(', ');
        const cost = task.mock ? '' : ` ($${taskMaxCost(task, cfg).toFixed(2)} ${tr('max', 'तक')})`;
        setPendingId(task.id);
        return say(tr(`I'll call ${who} ${when}${cost}. Okay?`, `मैं ${who} को ${when} कॉल करूँगा${cost}। ठीक है?`), true);
      }
      const cost = taskMaxCost(task, cfg);
      const names = task.candidates.slice(0, task.maxCalls).map((c) => c.name);
      const price = task.mock ? '' : ` ($${cost.toFixed(2)})`;
      const line = hindi.current
        ? (task.candidates.length === 1
          ? `मैं ${names[0]} को कॉल करूँगा${price}। शुरू करूँ?`
          : `मुझे ${task.candidates.length} जगह मिलीं। मैं ${names.join(', ')} को ${task.mode === 'book' ? 'तब तक कॉल करूँगा जब तक कोई कन्फर्म न कर दे' : 'कॉल करके तुलना करूँगा'}${price}। शुरू करूँ?`)
        : (task.candidates.length === 1
          ? `I'll call ${names[0]}${task.mock ? ' (mock, free)' : `, up to $${cost.toFixed(2)}`}. Shall I start?`
          : `I found ${task.candidates.length} places. I'll try ${names.join(', ')}${task.mode === 'book' ? ' until one confirms' : ' and compare'}${task.mock ? ' (mock, free)' : `, up to $${cost.toFixed(2)} in total`}. Shall I start?`);
      setPendingId(task.id);
      await say(line, true);
    } catch (e: any) {
      if (stale()) return;
      voice.setThinking(false);
      await say(e instanceof PlanError ? e.message : tr(`Sorry, something went wrong: ${e?.message ?? e}`, `माफ़ कीजिए, कुछ गड़बड़ हो गई: ${e?.message ?? e}`), e instanceof PlanError);
    }
  }

  function send() {
    const t = input;
    setInput('');
    viaVoice.current = false;
    void handle(t);
  }

  /** Stop button: cancel whatever Callwala is doing (understanding, thinking, searching). Nothing is dialed. */
  function stopAll() {
    tap();
    runRef.current++;
    voice.abort();
    push({ role: 'assistant', text: tr('Stopped. Tell me again whenever you want.', 'रोक दिया। जब चाहें फिर से बोलिए।') });
  }

  function micPress() {
    tap();
    if (voice.state === 'listening') return voice.stop();
    if (voice.state === 'transcribing' || voice.state === 'thinking') return stopAll();
    viaVoice.current = true;
    if (!settings.mockMode) void prefetchHere();
    void voice.listen();
  }

  // When a task from THIS chat finishes, Callwala tells you the result here (and says it, if you were talking).
  useEffect(() => {
    const finished = tasks?.filter((t) => t.chatId === chatId.current && !t.announced && t.report && ['done', 'needs_you', 'failed'].includes(t.status) && Date.now() - (t.updatedAt ?? 0) < 3 * 3600_000);
    if (!finished?.length) return;
    for (const t of finished) {
      void patchTask(t.id, { announced: true });
      const h = !!t.replyHindi;
      const head = t.status === 'done' ? '✅' : t.status === 'needs_you' ? (h ? '✋ आपकी ज़रूरत है:' : '✋ Needs you:') : '❌';
      const step = t.report!.nextSteps.find((n) => !n.done && n.priority === 'high');
      const text = `${head} ${t.report!.headline}${step ? `\n${h ? 'अगला काम' : 'Next'}: ${step.text}` : ''}`;
      push({ role: 'assistant', text, taskId: t.id });
      if (settings.speakReplies && viaVoice.current && voice.state === 'idle') void voice.speak(`${t.report!.headline}${step ? ' ' + step.text : ''}`, lang);
    }
  }, [tasks]);

  const empty = msgs.length === 0;
  // Calls running from OTHER chats show on top; this chat's tasks already appear inline.
  const inChat = new Set(msgs.map((m) => m.taskId).filter(Boolean));
  const running = tasks?.filter((t) => t.status === 'calling' && !inChat.has(t.id)) ?? [];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <LinearGradient colors={['rgba(239,43,45,0.18)', 'rgba(255,107,107,0.05)', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 420 }} pointerEvents="none" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: S.lg, paddingTop: S.sm, gap: 10 }}>
          <Pressable onPress={() => { tap(); setSidebar(true); }} hitSlop={10} accessibilityLabel="Open chats">
            <Ionicons name="menu" size={26} color={C.text} />
          </Pressable>
          <LinearGradient colors={GRAD.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="call" size={17} color="#fff" />
          </LinearGradient>
          <Text style={[T.h2, { fontSize: 20 }]}>Callwala</Text>
          <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {settings.wakeEnabled ? <Pill label={settings.wakeKeywordPath ? 'Hey Callwala' : `“${settings.wakeBuiltin}”`} color={C.accent} icon="ear" /> : null}
            {msgs.length ? (
              <Pressable onPress={() => { tap(); router.setParams({ chat: '', n: String(Date.now()) }); }} hitSlop={10} accessibilityLabel="New chat">
                <Ionicons name="create-outline" size={24} color={C.text} />
              </Pressable>
            ) : null}
            {/* Status only (long-press toggles mock mode for development). Settings has its own gear. */}
            <Pressable onLongPress={() => { tap(); void update({ mockMode: !settings.mockMode }); }} delayLongPress={1200} accessibilityLabel={settings.mockMode ? 'Mock mode' : 'Live mode'}>
              {settings.mockMode ? <Pill label="MOCK" color={C.accent2} icon="flask" /> : <Pill label="LIVE" color={C.success} icon="radio" />}
            </Pressable>
            <Pressable onPress={() => { tap(); router.push('/settings'); }} hitSlop={10} accessibilityLabel="Settings: Speko key, Google Maps key, your number">
              <Ionicons name="settings-outline" size={24} color={C.text} />
              {!settings.apiKey && !settings.mockMode ? (
                <View style={{ position: 'absolute', top: -2, right: -2, width: 10, height: 10, borderRadius: 5, backgroundColor: C.danger }} />
              ) : null}
            </Pressable>
          </View>
        </View>

        <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 24, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          {running.map((t) => <TaskCard key={t.id} task={t} compact onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })} />)}

          {!settings.mockMode && !settings.apiKey && loaded ? <SetupCard /> : null}
          {empty ? (
            <View style={{ flex: 1, justifyContent: 'center', gap: S.lg, paddingTop: 30 }}>
              <Text style={[T.display, { fontSize: 36, lineHeight: 42 }]}>What should{'\n'}I call about?</Text>
              <Text style={T.body}>
                Just say it. I'll find the right place, call as your disclosed AI assistant, and come back with the result.
              </Text>

              <View style={{ gap: 8 }}>
                {SUGGESTIONS.map((sg) => (
                  <Pressable key={sg.text} onPress={() => { tap(); viaVoice.current = false; void handle(sg.text); }}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: pressed ? C.surface2 : C.surface })}>
                    <Ionicons name={sg.icon} size={18} color={C.accent2} />
                    <Text style={{ color: C.textDim, fontSize: 15, fontWeight: '600', flex: 1 }}>“{sg.text}”</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            msgs.map((m) => <Bubble key={m.id} m={m} task={tasks?.find((t) => t.id === m.taskId)} onOpen={(id) => router.push({ pathname: '/task/[id]', params: { id } })} />)
          )}

          {voice.state === 'transcribing' ? (
            <Text style={[T.small, { alignSelf: 'flex-end' }]}>{hindi.current ? 'समझ रहा हूँ…' : 'Understanding…'}</Text>
          ) : null}
          {voice.state === 'listening' && voice.partial ? (
            <View style={{ alignSelf: 'flex-end', maxWidth: '85%', padding: 12, borderRadius: R.lg, borderWidth: 1, borderColor: C.accent + '66', borderStyle: 'dashed' }}>
              <Text style={{ color: C.textDim, fontSize: 16 }}>{voice.partial}…</Text>
            </View>
          ) : null}

          {pendingId ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => void confirmPending('yes')} style={[st.chip, { backgroundColor: C.success + '22', borderColor: C.success + '77' }]}>
                <Ionicons name="call" size={15} color={C.success} /><Text style={{ color: C.success, fontWeight: '800' }}>Yes, start</Text>
              </Pressable>
              <Pressable onPress={() => router.push({ pathname: '/task/[id]', params: { id: pendingId } })} style={st.chip}>
                <Ionicons name="list" size={15} color={C.textDim} /><Text style={{ color: C.textDim, fontWeight: '700' }}>Review</Text>
              </Pressable>
              <Pressable onPress={() => void confirmPending('no')} style={st.chip}>
                <Text style={{ color: C.muted, fontWeight: '700' }}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>

        {/* Composer */}
        <View style={{ paddingHorizontal: S.lg, paddingBottom: S.md, paddingTop: 6, gap: 10, alignItems: 'center' }}>
          {voice.error ? (
            <Text style={{ color: C.danger, fontWeight: '700', textAlign: 'center', fontSize: 14 }}>{voice.error}</Text>
          ) : null}
          {voice.state === 'listening' ? <LevelBars level={voice.level} /> : null}
          <Orb state={voice.state} onPress={micPress} />
          {voice.state === 'listening' ? (
            <Pressable onPress={() => voice.stop()} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 22, paddingVertical: 10, borderRadius: R.pill, backgroundColor: C.success }}>
              <Ionicons name="checkmark" size={18} color="#0B0D12" />
              <Text style={{ color: '#0B0D12', fontWeight: '900', fontSize: 15 }}>{hindi.current ? 'हो गया' : 'Done'}</Text>
            </Pressable>
          ) : null}
          {voice.state === 'thinking' || voice.state === 'transcribing' ? (
            <Pressable onPress={stopAll} accessibilityLabel="Stop" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 22, paddingVertical: 10, borderRadius: R.pill, backgroundColor: C.surface, borderWidth: 1, borderColor: C.danger }}>
              <Ionicons name="stop" size={16} color={C.danger} />
              <Text style={{ color: C.danger, fontWeight: '900', fontSize: 15 }}>{hindi.current ? 'रोकें' : 'Stop'}</Text>
            </Pressable>
          ) : null}
          <Text style={[T.small, { fontSize: 12.5 }]}>
            {voice.state === 'listening' ? (hindi.current ? 'सुन रहा हूँ… बोलकर रुकिए, या "हो गया" दबाइए' : 'Listening… stop talking or tap Done')
              : voice.state === 'transcribing' ? (hindi.current ? 'समझ रहा हूँ…' : 'Understanding…')
              : voice.state === 'thinking' ? (hindi.current ? 'सोच रहा हूँ…' : 'Thinking…')
              : voice.state === 'speaking' ? (hindi.current ? 'बोल रहा हूँ… रोकने के लिए टैप करें' : 'Speaking… tap to interrupt')
              : 'Tap and speak — Hindi, English or Hinglish'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: R.pill, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface, paddingHorizontal: 14 }}>
              <TextInput value={input} onChangeText={setInput} onSubmitEditing={send} placeholder="Or type: book a car wash at 1 pm" placeholderTextColor={C.faint}
                style={[{ flex: 1, color: C.text, fontSize: 15, paddingVertical: Platform.OS === 'web' ? 12 : 10 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any)]} returnKeyType="send" />
              {input.trim() ? (
                <Pressable onPress={send} hitSlop={8}><Ionicons name="arrow-up-circle" size={28} color={C.accent} /></Pressable>
              ) : null}
            </View>
            <Pressable onPress={() => router.push('/new')} style={[st.chip, { paddingHorizontal: 12 }]} accessibilityLabel="Manual call">
              <Ionicons name="keypad-outline" size={18} color={C.textDim} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      <Sidebar open={sidebar} onClose={() => setSidebar(false)} activeChatId={chatId.current}
        onNewChat={() => router.setParams({ chat: '', n: String(Date.now()) })}
        onOpenChat={(id) => router.setParams({ chat: id, n: String(Date.now()) })} />
    </SafeAreaView>
  );
}

function Bubble({ m, task, onOpen }: { m: Msg; task?: TaskRecord; onOpen: (id: string) => void }) {
  const me = m.role === 'user';
  return (
    <View style={{ alignSelf: me ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 8 }}>
      <View style={{ padding: 12, borderRadius: R.lg, borderTopRightRadius: me ? 6 : R.lg, borderTopLeftRadius: me ? R.lg : 6, backgroundColor: me ? C.accent + '2A' : C.surface, borderWidth: 1, borderColor: me ? C.accent + '55' : C.border }}>
        <Text style={{ color: C.text, fontSize: 15.5, lineHeight: 22 }}>{m.text}</Text>
      </View>
      {task ? <TaskCard task={task} compact onPress={() => onOpen(task.id)} /> : null}
      {task && ['awaiting_confirm', 'scheduled'].includes(task.status) ? <PlaceList task={task} /> : null}
    </View>
  );
}

function Orb({ state, onPress }: { state: VoiceState; onPress: () => void }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state === 'idle') { pulse.stopAnimation(); pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: state === 'listening' ? 1100 : 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [state]);
  const color = state === 'listening' ? C.accent2 : state === 'thinking' || state === 'transcribing' ? C.accent : state === 'speaking' ? C.success : C.accent;
  const icon: keyof typeof Ionicons.glyphMap = state === 'listening' ? 'stop' : state === 'thinking' || state === 'transcribing' ? 'sparkles' : state === 'speaking' ? 'volume-high' : 'mic';
  return (
    <Pressable onPress={onPress} accessibilityLabel="Talk to Callwala" style={{ width: 84, height: 84, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 84, height: 84, borderRadius: 42, backgroundColor: color, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }} />
      <LinearGradient colors={state === 'idle' ? GRAD.brand : [color, color]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', shadowColor: color, shadowOpacity: 0.6, shadowRadius: 18, elevation: 10 }}>
        <Ionicons name={icon} size={30} color="#fff" />
      </LinearGradient>
    </Pressable>
  );
}

const st = {
  chip: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: R.pill, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface },
};

/** First launch: the only two things Callwala needs. */
function SetupCard() {
  const { update } = useSettings();
  const [key, setKey] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    const num = phone ? toE164(phone) : '';
    if (num && !isE164(num)) return setErr('Use a full number, e.g. +91 98765 43210');
    setBusy(true); setErr(null);
    try {
      await testKey(key.trim());
      await update({ apiKey: key.trim(), ownerPhone: num, ...(name.trim() ? { ownerName: name.trim() } : {}), mockMode: false });
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  return (
    <Card glow style={{ gap: S.md }}>
      <Text style={T.h2}>Quick setup</Text>
      <Field label="Speko API key" value={key} onChangeText={setKey} placeholder="sk_live_…" autoCapitalize="none" autoCorrect={false} secureTextEntry icon="key-outline" />
      <Field label="Your name (said on every call)" value={name} onChangeText={setName} placeholder="e.g. Aditya" autoCapitalize="words" icon="person-outline" />
      <Field label="Your number (calls transfer here)" value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" keyboardType="phone-pad" icon="call-outline" />
      {err ? <Banner tone="danger" title="Problem">{err}</Banner> : null}
      <Button title="Save & start" icon="checkmark" loading={busy} disabled={!key.trim()} onPress={save} />
    </Card>
  );
}

/** Live microphone level so you can see Callwala is hearing you. */
function LevelBars({ level }: { level: number }) {
  const v = Math.min(1, level * 14);
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', height: 26 }}>
      {[0.5, 0.8, 1, 0.8, 0.5].map((k, i) => (
        <View key={i} style={{ width: 6, borderRadius: 3, backgroundColor: C.accent2, height: 4 + 22 * Math.max(0.08, v * k) }} />
      ))}
    </View>
  );
}

/** "my name is Aditya" / "मेरा नाम आदित्य है" / "Aditya" → "Aditya". */
function nameFrom(text: string): string | null {
  let t = text.trim().replace(/[.!?।,]+$/g, '');
  t = t.replace(/^(?:(?:hi|hello|ok|okay)[, ]+)?(?:my name is|my name's|name is|i am|i'm|this is|it's|call me|mera naam|mera name|मेरा नाम|मैं|naam)\s+/i, '');
  t = t.replace(/\s+(?:hai|hain|he|है|हूँ|हूं|hoon|hu)$/i, '').trim();
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 3 || /\d/.test(t)) return null;
  return words.map((w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, 'ek': 1, 'teen': 3, 'paanch': 5, 'panch': 5, 'das': 10, 'एक': 1, 'दो': 2, 'तीन': 3, 'पाँच': 5, 'पांच': 5, 'दस': 10 };
/** "after five" / "in 10 minutes" / "5 minute baad" / "एक घंटे बाद" → minutes to wait, else null. */
function delayMinutes(text: string): number | null {
  const t = text.toLowerCase();
  if (/(?:after|in)\s+(?:an|one|1)\s+hour/.test(t)) return 60;
  if (/(?:after|in)\s+half\s+an\s+hour|aadhe\s+ghante|आधे\s+घंटे/.test(t)) return 30;
  const m =t.match(/(?:after|in)\s+(\d+|[a-z]+)\s*(min|mins|minute|minutes|hour|hours|hr|hrs)?(?![a-z])/)
    ?? t.match(/(\d+|[a-z]+|[ऀ-ॿ]+)\s*(min|mins|minute|minutes|minat|मिनट|hour|hours|ghante|ghanta|घंटे|घंटा)\s*(?:baad|bad|बाद|later)/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUM[m[1]];
  if (!n) return null;
  const hours = /hour|hr|ghant|घंट/.test(m[2] ?? '');
  const mins = hours ? n * 60 : n;
  return mins >= 1 && mins <= 24 * 60 ? mins : null;
}
