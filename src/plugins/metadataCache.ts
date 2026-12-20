import { pluginCommand, type InstalledPlugin } from './client';

// Only provider metadata is cached. Playback URLs and sessions are always resolved live.
const STALE_TTL = 6 * 60 * 60_000;
const PERSIST_TTL = 7 * 24 * 60 * 60_000;
const LIMIT = 2500;
const MAX_PERSIST_CHARS = 3_000_000;
const STORAGE_KEY = 'hpp.metadataCache.v1';
const methods = new Set(['media.getDetail', 'media.listEpisodes', 'catalog.getCategories', 'catalog.getFilters', 'catalog.list', 'home.getSections', 'home.listSection']);
const persistableMethods = new Set(['catalog.getCategories', 'catalog.getFilters', 'catalog.list', 'home.getSections', 'home.listSection']);

function hasCacheableContent(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object' && 'items' in value && Array.isArray((value as { items?: unknown[] }).items)) {
    const items = (value as { items: Array<{ id?: unknown; title?: unknown; items?: unknown[] }> }).items;
    if (!items.length) return false;
    return items.some(it => it && (Array.isArray(it.items) ? it.items.length > 0 : Boolean(it.id && it.title)));
  }
  return value !== undefined && value !== null;
}

type Entry = { staleAt: number; expires: number; method: string; value?: unknown; pending?: Promise<unknown>; requestId?: string };
const entries = new Map<string, Entry>();
let persistTimer: number | undefined;

function hydrate() {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Array<[string, { staleAt: number; expires: number; method: string; value: unknown }]>;
    if (!Array.isArray(saved)) return;
    const now = Date.now();
    for (const [id, entry] of saved) {
      if (!id || !entry || typeof entry.expires !== 'number' || entry.expires <= now || !persistableMethods.has(entry.method) || !hasCacheableContent(entry.value)) continue;
      entries.set(id, { staleAt: entry.staleAt || 0, expires: entry.expires, method: entry.method, value: entry.value });
    }
  } catch { /* ignore corrupted cache */ }
}

function schedulePersist() {
  if (typeof localStorage === 'undefined') return;
  if (persistTimer !== undefined) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = undefined;
    try {
      const now = Date.now();
      const snapshot: Array<[string, { staleAt: number; expires: number; method: string; value: unknown }]> = [];
      for (const [id, entry] of entries) {
        if (entry.value === undefined || entry.expires <= now || !persistableMethods.has(entry.method)) continue;
        snapshot.push([id, { staleAt: entry.staleAt, expires: entry.expires, method: entry.method, value: entry.value }]);
      }
      while (snapshot.length > 0) {
        const serialized = JSON.stringify(snapshot);
        if (serialized.length <= MAX_PERSIST_CHARS) {
          localStorage.setItem(STORAGE_KEY, serialized);
          return;
        }
        snapshot.shift();
      }
      localStorage.removeItem(STORAGE_KEY);
    } catch { /* ignore storage quota errors */ }
  }, 300);
}

hydrate();

function key(plugin: InstalledPlugin, method: string, args: Record<string, unknown>) {
  return JSON.stringify([plugin.meta.id, plugin.revision, plugin.endpoint?.url, method, args]);
}

function trim() {
  while (entries.size > LIMIT) {
    const id = entries.keys().next().value!, entry = entries.get(id)!;
    if (entry.requestId) void pluginCommand('cancel', { requestId: entry.requestId }).catch(() => {});
    entries.delete(id);
  }
}

export function clearMetadataCache() {
  for (const entry of entries.values()) if (entry.requestId) void pluginCommand('cancel', { requestId: entry.requestId }).catch(() => {});
  entries.clear();
  if (typeof localStorage !== 'undefined') {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }
}

export function cancelPendingMetadata() {
  for (const [id, entry] of entries) {
    if (entry.requestId) void pluginCommand('cancel', { requestId: entry.requestId }).catch(() => {});
    if (entry.value === undefined) entries.delete(id);
  }
}

export function invalidatePluginMetadata(pluginId: string) {
  const prefix = JSON.stringify([pluginId]).slice(0, -1) + ',';
  let removed = false;
  for (const [id, entry] of entries) {
    if (id.startsWith(prefix)) {
      if (entry.requestId) void pluginCommand('cancel', { requestId: entry.requestId }).catch(() => {});
      entries.delete(id);
      removed = true;
    }
  }
  if (removed) schedulePersist();
}

export function peekStaleMetadata<T>(plugin: InstalledPlugin, method: string, args: Record<string, unknown>): { value: T; isStale: boolean } | undefined {
  const id = key(plugin, method, args), entry = entries.get(id), now = Date.now();
  if (!entry || entry.expires <= now) { entries.delete(id); return undefined; }
  if (entry.value === undefined) return undefined;
  entries.delete(id); entries.set(id, entry);
  return { value: entry.value as T, isStale: entry.staleAt <= now };
}

export function peekMetadata<T>(plugin: InstalledPlugin, method: string, args: Record<string, unknown>): T | undefined {
  const hit = peekStaleMetadata<T>(plugin, method, args);
  return hit && !hit.isStale ? hit.value : undefined;
}

export function storeMetadata(plugin: InstalledPlugin, method: string, args: Record<string, unknown>, value: unknown) {
  const id = key(plugin, method, args), now = Date.now();
  entries.delete(id);
  entries.set(id, { method, value, staleAt: now + STALE_TTL, expires: now + PERSIST_TTL });
  trim();
  if (persistableMethods.has(method)) schedulePersist();
}

export async function readMetadata<T>(plugin: InstalledPlugin, method: string, args: Record<string, unknown>, refresh = false, notifyAuth = true): Promise<T> {
  if (!methods.has(method)) throw new Error('This method cannot be cached: ' + method);
  const id = key(plugin, method, args);
  if (!refresh) {
    const value = peekMetadata<T>(plugin, method, args);
    if (value !== undefined) return value;
    const pending = entries.get(id)?.pending;
    if (pending) return pending as Promise<T>;
  }
  const previous = entries.get(id);
  const now = Date.now();
  const entry: Entry = {
    method,
    value: previous?.value,
    staleAt: previous?.staleAt ?? 0,
    expires: Math.max(previous?.expires ?? 0, now + PERSIST_TTL),
    requestId: crypto.randomUUID(),
  };
  // A shared read survives route changes; its result may only update a live consumer.
  entry.pending = pluginCommand<T>('call', { id: plugin.meta.id, method, args, requestId: entry.requestId }, { notifyAuth }).then(value => {
    if (entries.get(id) === entry) {
      if (hasCacheableContent(value)) {
        const doneAt = Date.now();
        entry.value = value;
        entry.staleAt = doneAt + STALE_TTL;
        entry.expires = doneAt + PERSIST_TTL;
        delete entry.pending;
        delete entry.requestId;
        if (persistableMethods.has(method)) schedulePersist();
      } else {
        entries.delete(id);
      }
    }
    return value;
  }, error => {
    if (entries.get(id) === entry) {
      if (entry.value !== undefined) { delete entry.pending; delete entry.requestId; }
      else entries.delete(id);
    }
    throw error;
  });
  entries.set(id, entry); trim();
  return entry.pending as Promise<T>;
}
