// ChatGPT/Claude-style sidebar: new chat, saved chats (grouped by day), jobs and settings.
import { useEffect, useRef } from 'react';
import { Alert, Animated, Dimensions, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteChat, useChats, type Chat } from '@/lib/chats';
import { openSteps, useTasks } from '@/lib/tasks';
import { tap } from '@/components/ui';
import { C, R, S, T } from '@/lib/theme';

const W = Math.min(340, Dimensions.get('window').width * 0.84);

function group(chats: Chat[]) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const today = start.getTime(), yesterday = today - 86400000, week = today - 6 * 86400000;
  const g: [string, Chat[]][] = [['Today', []], ['Yesterday', []], ['Previous 7 days', []], ['Older', []]];
  for (const c of chats) (c.updatedAt >= today ? g[0] : c.updatedAt >= yesterday ? g[1] : c.updatedAt >= week ? g[2] : g[3])[1].push(c);
  return g.filter(([, l]) => l.length);
}

export function Sidebar({ open, onClose, activeChatId, onNewChat, onOpenChat }: {
  open: boolean; onClose: () => void; activeChatId: string; onNewChat: () => void; onOpenChat: (id: string) => void;
}) {
  const router = useRouter();
  const chats = useChats();
  const tasks = useTasks() ?? [];
  const x = useRef(new Animated.Value(-W)).current;
  useEffect(() => { Animated.timing(x, { toValue: open ? 0 : -W, duration: 220, useNativeDriver: true }).start(); }, [open]);

  const todo = tasks.reduce((n, t) => n + openSteps(t).length, 0);
  const scheduled = tasks.filter((t) => t.status === 'scheduled').length;
  const running = tasks.filter((t) => t.status === 'calling').length;
  const needsYou = new Set(tasks.filter((t) => openSteps(t).some((s) => s.priority === 'high') || t.status === 'calling').map((t) => t.chatId));

  const go = (fn: () => void) => { tap(); onClose(); setTimeout(fn, 160); };

  function remove(c: Chat) {
    const doIt = () => void deleteChat(c.id);
    if (Platform.OS === 'web') return doIt();
    Alert.alert('Delete chat?', c.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: doIt }]);
  }

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <Animated.View style={{ width: W, height: '100%', transform: [{ translateX: x }] }}>
          <Pressable style={{ flex: 1, backgroundColor: C.bgElev, borderRightWidth: 1, borderRightColor: C.border }}>
            <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
              <View style={{ padding: S.lg, gap: S.sm }}>
                <Pressable onPress={() => go(onNewChat)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: R.md, backgroundColor: pressed ? C.surface2 : C.accent + '22', borderWidth: 1, borderColor: C.accent + '55' })}>
                  <Ionicons name="create-outline" size={20} color={C.accent} />
                  <Text style={{ color: C.text, fontWeight: '800', fontSize: 15.5 }}>New chat</Text>
                </Pressable>
                <Item icon="list" label="Tasks & jobs" badge={todo ? `${todo} to do` : running ? `${running} calling` : scheduled ? `${scheduled} scheduled` : undefined}
                  onPress={() => go(() => router.push('/history'))} />
              </View>

              <ScrollView contentContainerStyle={{ paddingHorizontal: S.sm, paddingBottom: S.lg }}>
                {chats.length === 0 ? <Text style={[T.small, { padding: S.lg }]}>Your chats will appear here.</Text> : null}
                {group(chats).map(([label, list]) => (
                  <View key={label} style={{ marginTop: S.md }}>
                    <Text style={[T.label, { paddingHorizontal: S.md, marginBottom: 4 }]}>{label}</Text>
                    {list.map((c) => {
                      const active = c.id === activeChatId;
                      return (
                        <Pressable key={c.id} onPress={() => go(() => onOpenChat(c.id))} onLongPress={() => remove(c)}
                          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: S.md, paddingVertical: 11, borderRadius: R.sm, backgroundColor: active ? C.surface2 : pressed ? C.surface : 'transparent' })}>
                          <Text style={{ color: active ? C.text : C.textDim, fontSize: 15, flex: 1 }} numberOfLines={1}>{c.title}</Text>
                          {needsYou.has(c.id) ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.warn }} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>

              <View style={{ padding: S.md, borderTopWidth: 1, borderTopColor: C.border }}>
                <Item icon="settings-outline" label="Settings" onPress={() => go(() => router.push('/settings'))} />
              </View>
            </SafeAreaView>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function Item({ icon, label, badge, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; badge?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: R.md, backgroundColor: pressed ? C.surface2 : 'transparent' })}>
      <Ionicons name={icon} size={20} color={C.textDim} />
      <Text style={{ color: C.text, fontWeight: '700', fontSize: 15, flex: 1 }}>{label}</Text>
      {badge ? <Text style={{ color: C.warn, fontWeight: '800', fontSize: 12.5 }}>{badge}</Text> : null}
    </Pressable>
  );
}
