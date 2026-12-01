// Call history in AsyncStorage, with a tiny subscribe mechanism so screens stay in sync.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import type { CallRecord } from './speko/types';

const KEY = 'callwala.calls.v1';
let cache: CallRecord[] | null = null;
const listeners = new Set<(calls: CallRecord[]) => void>();

async function load(): Promise<CallRecord[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as CallRecord[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function persist(next: CallRecord[]) {
  cache = next;
  listeners.forEach((l) => l(next));
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function listCalls() {
  return load();
}

export async function getCall(id: string) {
  return (await load()).find((c) => c.id === id);
}

export async function upsertCall(rec: CallRecord) {
  const all = await load();
  const i = all.findIndex((c) => c.id === rec.id);
  const next = i >= 0 ? all.map((c) => (c.id === rec.id ? rec : c)) : [rec, ...all];
  next.sort((a, b) => b.createdAt - a.createdAt);
  await persist(next);
}

export async function patchCall(id: string, patch: Partial<CallRecord>) {
  const cur = await getCall(id);
  if (!cur) return undefined;
  // never overwrite known values with undefined
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<CallRecord>;
  const next = { ...cur, ...clean };
  await upsertCall(next);
  return next;
}

export async function deleteCall(id: string) {
  await persist((await load()).filter((c) => c.id !== id));
}

export async function clearHistory() {
  await persist([]);
}

export function useCalls() {
  const [calls, setCalls] = useState<CallRecord[]>(cache ?? []);
  useEffect(() => {
    let alive = true;
    load().then((c) => alive && setCalls(c));
    listeners.add(setCalls);
    return () => {
      alive = false;
      listeners.delete(setCalls);
    };
  }, []);
  return calls;
}

export function useCall(id: string | undefined) {
  const calls = useCalls();
  return id ? calls.find((c) => c.id === id) : undefined;
}
