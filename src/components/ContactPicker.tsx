// A contacts button for phone fields. One number -> fills it; several -> a small sheet to choose.
import { useState } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { canPickContacts, pickContact, type PickedContact } from '@/lib/contacts';
import { prettyPhone } from '@/lib/format';
import { tap } from '@/components/ui';
import { C, R, S, T } from '@/lib/theme';

export function ContactPickerButton({ onPick }: { onPick: (number: string, name: string) => void }) {
  const [choices, setChoices] = useState<PickedContact | null>(null);
  if (!canPickContacts) return null;

  async function open() {
    tap();
    try {
      const c = await pickContact();
      if (!c) return;
      if (c.numbers.length === 0) return Alert.alert('No phone number', `${c.name} has no phone number saved.`);
      if (c.numbers.length === 1) return onPick(c.numbers[0].number, c.name);
      setChoices(c);
    } catch (e: any) {
      Alert.alert('Contacts', e?.message ?? String(e));
    }
  }

  return (
    <>
      <Pressable onPress={open} accessibilityLabel="Pick from contacts" hitSlop={10}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: R.pill, backgroundColor: pressed ? C.surface2 : 'rgba(239,43,45,0.14)' })}>
        <Ionicons name="people" size={15} color={C.accent} />
        <Text style={{ color: C.accent, fontWeight: '700', fontSize: 13 }}>Contacts</Text>
      </Pressable>

      <Modal visible={!!choices} transparent animationType="fade" onRequestClose={() => setChoices(null)}>
        <Pressable onPress={() => setChoices(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
          <Pressable style={{ backgroundColor: C.bgElev, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: S.xl, gap: S.md, borderWidth: 1, borderColor: C.border }}>
            <Text style={T.h3}>{choices?.name}</Text>
            <Text style={T.small}>Which number should Callwala use?</Text>
            {choices?.numbers.map((n) => (
              <Pressable key={n.number} onPress={() => { tap(); onPick(n.number, choices.name); setChoices(null); }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: pressed ? C.surface2 : C.surface })}>
                <Ionicons name="call-outline" size={18} color={C.accent2} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }}>{prettyPhone(n.number)}</Text>
                  <Text style={[T.small, { fontSize: 12, textTransform: 'capitalize' }]}>{n.label}</Text>
                </View>
              </Pressable>
            ))}
            <Pressable onPress={() => setChoices(null)} style={{ alignItems: 'center', padding: 12 }}>
              <Text style={{ color: C.muted, fontWeight: '700' }}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
