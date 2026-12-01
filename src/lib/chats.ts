// Chat sessions, like ChatGPT/Claude: each conversation is saved separately and listed in the sidebar.
// Opening the app starts a fresh chat; a chat is only saved once you say something in it.
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ChatMsg { id: string; role: 'user' | 'assistant'; text: string; taskId?: string; at: number }
export interface Chat { id: string; title: string; createdAt: number; updatedAt: number; messages: ChatMsg[]; pendingTaskId?: string }

const KEY = 'callwala.chats.v1';
const LEGACY_KEY = 'callwala.chat.v1'; // single chat from v1.x
const MAX_CHATS = 200;
const KEY_RE = /sk_[A-Za-z0-9_-]{12,}/;

type Listener = (all: Chat[]) => void;
const listeners = new Set<Listener>();
let cache: Chat[] | null = null;

async function load(): Promise<Chat[]> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  let all: Chat[] = raw ? JSON.parse(raw) : [];
  // Migrate the old single conversation into the first saved chat.
  const legacy = await AsyncStorage.getItem(LEGACY_KEY).catch(() => null);
  if (legacy) {
    const msgs: ChatMsg[] = (JSON.parse(legacy) as ChatMsg[]).filter((m) => !KEY_RE.test(m.text) && !/paste your Speko API key/i.test(m.text));
    if (msgs.length) all.push({ id: newChatId(), title: titleFrom(msgs), createdAt: msgs[0].at, updatedAt: msgs[msgs.length - 1].at, messages: msgs });
    await AsyncStorage.removeItem(LEGACY_KEY).catch(() => {});
    await AsyncStorage.setItem(KEY, JSON.stringify(all)).catch(() => {});
  }
  cache = all;
  return all;
}

async function save(all: Chat[]) {
  all = all.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  cache = all;
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  listeners.forEach((l) => l(all));
}

export const newChatId = () => `chat-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function titleFrom(msgs: ChatMsg[]) {
  const first = msgs.find((m) => m.role === 'user')?.text ?? 'New chat';
  return first.length > 48 ? first.slice(0, 46) + '…' : first;
}

export const listChats = async () => (await load()).slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const getChat = async (id: string) => (await load()).find((c) => c.id === id);

/** Save (or create) a chat. Never stores API keys. */
export async function saveChat(chat: Chat) {
  const clean = { ...chat, messages: chat.messages.filter((m) => !KEY_RE.test(m.text)) };
  if (!clean.messages.length) return;
  const all = await load();
  const i = all.findIndex((c) => c.id === clean.id);
  const next = { ...clean, title: chat.title && chat.title !== 'New chat' ? chat.title : titleFrom(clean.messages), updatedAt: Date.now() };
  if (i >= 0) all[i] = next; else all.push(next);
  await save([...all]);
}

export async function deleteChat(id: string) { await save((await load()).filter((c) => c.id !== id)); }
export async function clearChats() { await save([]); }

export function useChats() {
  const [all, setAll] = useState<Chat[]>([]);
  useEffect(() => {
    let live = true;
    const l: Listener = (a) => live && setAll(a);
    listeners.add(l);
    void listChats().then((a) => live && setAll(a));
    return () => { live = false; listeners.delete(l); };
  }, []);
  return all;
}
