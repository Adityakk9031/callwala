// No bottom tabs: the app is driven by the chat and its sidebar (like ChatGPT / Claude).
import { Stack } from 'expo-router';
import { C } from '@/lib/theme';

export default function MainLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'slide_from_right' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="history" />
      <Stack.Screen name="settings" />
    </Stack>
  );
}
