import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, Button, Card, Divider, InfoRow, Pill, Screen } from '@/components/ui';
import { useSettings } from '@/lib/settings';
import { clearDraft, getDraft } from '@/lib/draft';
import { startCall } from '@/lib/service';
import { friendlyError } from '@/lib/speko/client';
import { estimateCost, usd } from '@/lib/speko/cost';
import { LANGUAGES, MAX_CALL_SECONDS, TRANSFER_RING_SECONDS, firstMessageFor } from '@/lib/speko/agent';
import { prettyPhone } from '@/lib/format';
import { C, S, T } from '@/lib/theme';

export default function Confirm() {
  const router = useRouter();
  const { settings } = useSettings();
  const d = getDraft();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!d) {
    return (
      <Screen edges={[]}>
        <Banner tone="info" title="Nothing to confirm">Start a new call first.</Banner>
        <Button title="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  const transferTo = settings.ownerPhone && settings.ownerPhone !== d.to ? settings.ownerPhone : undefined;
  const cost = estimateCost(d.to, MAX_CALL_SECONDS, transferTo);
  const mock = settings.mockMode;
  const blocked = !mock && !settings.apiKey;

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const rec = await startCall(settings, d!);
      clearDraft();
      router.replace({ pathname: '/call/[id]', params: { id: rec.id } });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        {mock ? <Pill label="MOCK MODE · no real call · $0" color={C.accent2} icon="flask" /> : <Pill label="REAL CALL · uses Speko credit" color={C.warn} icon="flash" />}
      </View>

      <Card>
        <InfoRow icon="sparkles-outline" label="Task" value={d.task} />
        {d.flexibility ? (<><Divider /><InfoRow icon="options-outline" label="Flexibility" value={d.flexibility} /></>) : null}
        <Divider />
        <InfoRow icon="call-outline" label="Calling" value={d.toName ? `${d.toName} · ${prettyPhone(d.to)}` : prettyPhone(d.to)} />
        <Divider />
        <InfoRow icon="language-outline" label="Language" value={d.language === 'en' ? 'English' : `${LANGUAGES[d.language].name} · ${LANGUAGES[d.language].native}`} />
        <Divider />
        <InfoRow icon="person-outline" label="On behalf of" value={d.ownerName} />
        <Divider />
        <InfoRow icon="hand-left-outline" label="Take over" color={transferTo ? C.warn : C.muted}
          value={transferTo ? `Transfers to ${prettyPhone(transferTo)} if they need you (rings ${TRANSFER_RING_SECONDS}s)` : 'Off — the agent will say you\'ll call back'} />
      </Card>

      <Card glow={!mock}>
        <Text style={T.label}>Estimated cost</Text>
        {mock ? (
          <Text style={[T.h1, { marginTop: 6 }]}>$0.00 <Text style={[T.small]}>mock call</Text></Text>
        ) : (
          <View style={{ gap: 10, marginTop: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <Text style={T.display}>~{usd(cost.typical)}</Text>
              <Text style={T.small}>for a typical 1-minute call</Text>
            </View>
            <Row k={`Max (${MAX_CALL_SECONDS / 60} min cap)`} v={usd(cost.max)} />
            {transferTo ? <Row k="Max incl. transfer leg to you" v={usd(cost.maxWithTransfer)} /> : null}
            <Text style={T.small}>
              $0.09/min agent + ~$0.057/min India mobile, billed from when they answer. No answer = no talk-time charge.
              Shared Speko number: max 10 calls/hour.
            </Text>
          </View>
        )}
      </Card>

      <Card style={{ gap: 6 }}>
        <Text style={T.label}>Safety rules on every call</Text>
        <Rule t={`Opens with "${firstMessageFor(d.language, d.ownerName)}"`} />
        <Rule t={`Speaks only ${LANGUAGES[d.language].name}; if they reply in another language it apologises and ends the call`} />
        <Rule t="Never pretends to be human; hangs up if they object" />
        <Rule t="Never handles payments, card numbers, OTPs or passwords" />
        <Rule t={`Hard limit: ${MAX_CALL_SECONDS / 60} minutes`} />
      </Card>

      {blocked ? <Banner tone="warn" title="No API key">Add your Speko key in Settings, or switch on Mock mode.</Banner> : null}
      {err ? <Banner tone="danger" title="Call not placed">{err}</Banner> : null}

      <Button
        title={mock ? 'Start mock call' : `Yes, call now (≤ ${usd(transferTo ? cost.maxWithTransfer : cost.max)})`}
        icon="call" variant={mock ? 'primary' : 'success'} loading={busy} disabled={blocked} onPress={go}
      />
      <Button title="Edit" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={T.body}>{k}</Text>
      <Text style={[T.body, { color: C.text, fontWeight: '700' }]}>{v}</Text>
    </View>
  );
}

function Rule({ t }: { t: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <Text style={{ color: C.success, fontWeight: '900' }}>✓</Text>
      <Text style={[T.small, { color: C.textDim, flex: 1 }]}>{t}</Text>
    </View>
  );
}
