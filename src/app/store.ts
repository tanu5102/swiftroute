import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  collection, disableNetwork, doc, enableNetwork, getDoc, initializeFirestore, onSnapshot,
  persistentLocalCache, serverTimestamp, setDoc, Timestamp,
} from 'firebase/firestore';
import { firebaseConfig } from './firebase-config';
import { AppEvent, Role } from './model';

export const localMode = firebaseConfig.apiKey.startsWith('YOUR_');

export interface Session { id: string; key: string; start: number; }

export interface Store {
  add(event: AppEvent): Promise<void>;
  watch(next: (events: AppEvent[]) => void, fail: (e: Error) => void): void;
  setOffline(offline: boolean): Promise<void>;
}

const read = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
};
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

export function loadSession(): Session {
  const old = read<Session | null>('sr-session', null);
  if (old?.key && Date.now() - old.start < 12 * 3_600_000) return old;
  return newSession();
}

export function newSession(): Session {
  // The key is the secret needed to join this workspace. The ID alone is not enough.
  const session = { id: crypto.randomUUID(), key: crypto.randomUUID() + crypto.randomUUID(), start: Date.now() };
  write('sr-session', session);
  write('sr-offline', false);
  return session;
}

export const driverIsOffline = () => read('sr-offline', false);

/** Browser-only stand-in for the shared database. The driver has a separate outbox and cache. */
function localStores(session: Session): Record<Role, Store> {
  const shared = `sr-shared-${session.id}`, outbox = `sr-outbox-${session.id}`, cache = `sr-cache-${session.id}`;
  const listeners: (() => void)[] = [];
  const emit = () => listeners.forEach((l) => l());
  const publish = (list: AppEvent[]) => {
    const all = read<AppEvent[]>(shared, []);
    const now = new Date().toISOString();
    for (const e of list) if (!all.some((x) => x.id === e.id)) all.push({ ...e, pending: false, receivedAt: now });
    write(shared, all);
  };
  const held = () => driverIsOffline() || !navigator.onLine;
  const flush = () => {
    if (held()) return;
    publish(read<AppEvent[]>(outbox, []));
    write(outbox, []);
    emit();
  };
  window.addEventListener('online', flush);
  window.addEventListener('offline', () => {
    if (!driverIsOffline()) write(cache, read(shared, []));
    emit();
  });
  flush();
  const make = (role: Role): Store => ({
    async add(event) {
      if (role === 'driver' && held()) write(outbox, [...read<AppEvent[]>(outbox, []), { ...event, pending: true }]);
      else publish([event]);
      emit();
    },
    watch(next) {
      const send = () => next(role === 'driver' && held()
        ? [...read<AppEvent[]>(cache, []), ...read<AppEvent[]>(outbox, [])]
        : read<AppEvent[]>(shared, []));
      listeners.push(send);
      send();
    },
    async setOffline(offline) {
      if (offline && navigator.onLine) write(cache, read(shared, []));
      write('sr-offline', offline);
      if (offline) emit();
      else { flush(); emit(); }
    },
  });
  return { office: make('office'), driver: make('driver'), customer: make('customer') };
}

/** One Firebase app per role, so each role has its own cache and network switch. */
async function firebaseStore(role: Role, session: Session): Promise<Store> {
  const app = initializeApp(firebaseConfig, role);
  const db = initializeFirestore(app, { localCache: persistentLocalCache() });
  const auth = getAuth(app);
  // disableNetwork() is forgotten on reload, so restore it before anything can sync.
  if (role === 'driver' && driverIsOffline()) await disableNetwork(db);
  await auth.authStateReady();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;

  // Join once while online. Later loads skip this, so they never wait for the network.
  const joinedKey = `sr-joined-${session.id}-${role}-${user.uid}`;
  if (!read(joinedKey, false)) {
    if (!navigator.onLine) throw new Error('Connect to the internet once to set up this demo.');
    const workspace = doc(db, 'workspaces', session.id);
    if (role === 'office') {
      // Rejected if the workspace already exists; the membership step below still checks the key.
      await setDoc(workspace, { owner: user.uid, joinKey: session.key }).catch(() => undefined);
    }
    const member = doc(db, 'workspaces', session.id, 'members', user.uid);
    if (!(await getDoc(member)).exists()) await setDoc(member, { role, joinKey: session.key });
    write(joinedKey, true);
  }
  const events = collection(db, 'workspaces', session.id, 'events');
  return {
    // The promise settles only after the server answers, so the UI must not wait for it.
    add({ id, type, deliveryId, role: by, at, data }) {
      return setDoc(doc(events, id), { type, deliveryId, role: by, at, data, syncedAt: serverTimestamp() });
    },
    watch(next, fail) {
      onSnapshot(events, { includeMetadataChanges: true }, (snap) => next(snap.docs.map((d) => {
        const { syncedAt, ...rest } = d.data();
        return { ...rest, id: d.id, pending: d.metadata.hasPendingWrites,
          receivedAt: syncedAt instanceof Timestamp ? syncedAt.toDate().toISOString() : undefined } as AppEvent;
      })), fail);
    },
    async setOffline(offline) {
      write('sr-offline', offline);
      await (offline ? disableNetwork(db) : enableNetwork(db));
    },
  };
}

export async function createStores(session: Session): Promise<Record<Role, Store>> {
  if (localMode) return localStores(session);
  return {
    office: await firebaseStore('office', session),
    driver: await firebaseStore('driver', session),
    customer: await firebaseStore('customer', session),
  };
}
