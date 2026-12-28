import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { User } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_BOOTSTRAP_EMAIL = 'zezayiexeviour83@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

function safeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || 'item';
}

export async function ensureFirebaseUserProfile(fbUser: FirebaseUser): Promise<User> {
  const uid = fbUser.uid;
  const email = (fbUser.email || '').slice(0, 254);
  const displayName = (fbUser.displayName || email.split('@')[0] || 'SeedShelf Member').slice(0, 80);
  const photoURL = (fbUser.photoURL || '').slice(0, 500);

  if (fbUser.emailVerified && email) {
    const publicRef = doc(db, 'usersPublic', uid);
    try {
      const publicSnap = await getDoc(publicRef);
      if (!publicSnap.exists()) {
        await setDoc(publicRef, {
          uid,
          displayName,
          ...(photoURL ? { photoURL } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `usersPublic/${uid}`);
    }

    const privateRef = doc(db, 'usersPrivate', uid);
    try {
      const privateSnap = await getDoc(privateRef);
      if (!privateSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email,
          role: 'member',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `usersPrivate/${uid}`);
    }
  }

  let isAdmin = Boolean(fbUser.emailVerified && email === ADMIN_BOOTSTRAP_EMAIL);
  if (!isAdmin && fbUser.emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      isAdmin = adminSnap.exists();
    } catch {
      isAdmin = false;
    }
  }

  const createdSec = fbUser.metadata.creationTime
    ? Math.floor(new Date(fbUser.metadata.creationTime).getTime() / 1000)
    : Math.floor(Date.now() / 1000);

  return {
    id: 0,
    uid,
    email,
    username: displayName,
    isAdmin,
    created: Number.isFinite(createdSec) ? createdSec : Math.floor(Date.now() / 1000),
    provider: 'firebase',
  };
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return ensureFirebaseUserProfile(cred.user);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(
  cb: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      cb(null);
      return;
    }
    try {
      const user = await ensureFirebaseUserProfile(fbUser);
      cb(user);
    } catch {
      cb({
        id: 0,
        uid: fbUser.uid,
        email: fbUser.email || '',
        username: fbUser.displayName || fbUser.email || 'Member',
        isAdmin: Boolean(fbUser.emailVerified && fbUser.email === ADMIN_BOOTSTRAP_EMAIL),
        created: Math.floor(Date.now() / 1000),
        provider: 'firebase',
      });
    }
  });
}

export async function recordSearchHistoryFirestore(
  uid: string,
  term: string,
  source: 'all' | 'web' | 'local',
  category: string
): Promise<void> {
  const cleanTerm = term.trim().slice(0, 120);
  if (!cleanTerm || !auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return;
  }
  const path = `usersPrivate/${uid}/history`;
  try {
    await addDoc(collection(db, 'usersPrivate', uid, 'history'), {
      userId: uid,
      term: cleanTerm,
      source,
      category: category.slice(0, 80),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export interface FirebaseSavedItem {
  id: string;
  kind: 'web' | 'torrent';
  refId: string;
  title: string;
  category: string;
  size: number;
  magnet?: string;
  torrentUrl?: string;
}

export async function saveItemToFirestore(
  uid: string,
  item: Omit<FirebaseSavedItem, 'id'>
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    throw new Error('Please sign in with a verified Google account to save items.');
  }
  const docId = safeDocId(`${item.kind}_${item.refId}`);
  const path = `usersPrivate/${uid}/saved/${docId}`;
  try {
    await setDoc(doc(db, 'usersPrivate', uid, 'saved', docId), {
      userId: uid,
      kind: item.kind,
      refId: item.refId.slice(0, 160),
      title: item.title.slice(0, 240),
      category: (item.category || 'Other').slice(0, 80),
      size: Math.max(0, Number(item.size) || 0),
      ...(item.magnet ? { magnet: item.magnet.slice(0, 2000) } : {}),
      ...(item.torrentUrl ? { torrentUrl: item.torrentUrl.slice(0, 1000) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadSavedItemsFromFirestore(uid: string): Promise<FirebaseSavedItem[]> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const path = `usersPrivate/${uid}/saved`;
  try {
    const q = query(
      collection(db, 'usersPrivate', uid, 'saved'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        kind: data.kind === 'torrent' ? 'torrent' : 'web',
        refId: String(data.refId || ''),
        title: String(data.title || ''),
        category: String(data.category || 'Other'),
        size: Number(data.size || 0),
        magnet: typeof data.magnet === 'string' ? data.magnet : undefined,
        torrentUrl: typeof data.torrentUrl === 'string' ? data.torrentUrl : undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function removeSavedItemFromFirestore(uid: string, docId: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const path = `usersPrivate/${uid}/saved/${docId}`;
  try {
    await deleteDoc(doc(db, 'usersPrivate', uid, 'saved', safeDocId(docId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadHistoryFromFirestore(
  uid: string
): Promise<Array<{ id: string; term: string; source: string; category: string }>> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const path = `usersPrivate/${uid}/history`;
  try {
    const q = query(
      collection(db, 'usersPrivate', uid, 'history'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        term: String(data.term || ''),
        source: String(data.source || 'all'),
        category: String(data.category || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function clearHistoryFromFirestore(uid: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const items = await loadHistoryFromFirestore(uid);
  for (const item of items) {
    try {
      await deleteDoc(doc(db, 'usersPrivate', uid, 'history', safeDocId(item.id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `usersPrivate/${uid}/history/${item.id}`);
    }
  }
}

export async function publishTorrentToFirestore(payload: {
  name: string;
  infohash: string;
  magnet: string;
  size: number;
  category: string;
  description: string;
  trackers: string[];
}): Promise<string> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Please sign in with Google first.');
  }
  const cleanHash = payload.infohash.trim().toLowerCase();
  if (!/^[a-f0-9]{40,64}$/.test(cleanHash)) {
    throw new Error('Info hash must be a 40-character SHA-1 (or 64-character SHA-256) hex string.');
  }
  const isAdmin = fbUser.email === ADMIN_BOOTSTRAP_EMAIL;
  const path = 'torrents';
  try {
    const docRef = await addDoc(collection(db, 'torrents'), {
      ownerId: fbUser.uid,
      ownerName: (fbUser.displayName || fbUser.email || 'Member').slice(0, 80),
      name: payload.name.trim().slice(0, 200),
      infohash: cleanHash,
      magnet: payload.magnet.trim().slice(0, 2500),
      size: Math.max(0, Number(payload.size) || 0),
      category: (payload.category || 'Other').slice(0, 80),
      description: payload.description.trim().slice(0, 2000),
      trackers: payload.trackers.slice(0, 20).map((t) => String(t).slice(0, 300)),
      approved: isAdmin,
      reports: 0,
      downloads: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
