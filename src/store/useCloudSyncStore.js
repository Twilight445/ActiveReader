import { create } from 'zustand';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { auth } from '../firebase';
import useSettingsStore from './useSettingsStore';

export const cloudErrorMessage = (error) => {
  switch (error?.code) {
    case 'permission-denied':
    case 'unauthenticated':
      return 'Cloud access denied. Check that the owner-only Firestore rules are published for this Firebase project. Your local books are safe.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Google sign-in is not enabled in the Firebase project. Enable it in Authentication settings.';
    case 'auth/unauthorized-domain':
      return 'This website domain is not authorized in Firebase Authentication.';
    case 'auth/popup-blocked':
      return 'Allow the sign-in popup in your browser and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled. You can keep reading offline.';
    case 'unavailable':
    case 'auth/network-request-failed':
      return 'Cloud service is unavailable. Check your connection and retry; local reading still works.';
    case 'resource-exhausted':
      return 'Cloud storage or request quota has been reached. Local reading still works.';
    case 'invalid-argument':
      return 'Some local data could not be saved to Firestore. Your local copy is preserved.';
    default:
      return 'Cloud sync could not connect. Check the Firebase configuration and try again.';
  }
};

const useCloudSyncStore = create((set, get) => ({
  user: null,
  authReady: false,
  authPending: false,
  status: 'local',
  error: '',
  attempt: 0,
  setUser: (user) => {
    if (!user) {
      set({ user: null, authReady: true, status: 'local', error: '' });
      return;
    }
    const settings = useSettingsStore.getState();
    if (settings.syncOwnerUid && settings.syncOwnerUid !== user.uid) {
      set({ user, authReady: true, status: 'blocked', error: 'This browser’s library is linked to a different account. Use that account or a separate browser profile.' });
      return;
    }
    if (!settings.syncOwnerUid) settings.setSyncOwnerUid(user.uid);
    set({ user, authReady: true, status: 'connecting', error: '' });
  },
  signIn: async () => {
    if (get().authPending) return;
    set({ authPending: true, error: '' });
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      set({ error: cloudErrorMessage(error) });
    } finally {
      set({ authPending: false });
    }
  },
  signOut: async () => {
    if (get().authPending) return;
    set({ authPending: true });
    try { await signOut(auth); }
    catch (error) { set({ error: cloudErrorMessage(error) }); }
    finally { set({ authPending: false }); }
  },
  retry: () => {
    if (get().user && get().status !== 'blocked') {
      set(state => ({ status: 'connecting', error: '', attempt: state.attempt + 1 }));
    }
  },
  markReady: (uid) => {
    if (get().user?.uid === uid && get().status === 'connecting') {
      set({ status: 'ready', error: '' });
    }
  },
  fail: (uid, error) => {
    const state = get();
    if (state.user?.uid !== uid || !['connecting', 'ready'].includes(state.status)) return;
    set({ status: 'error', error: cloudErrorMessage(error) });
  },
  authFailed: (error) => set({ user: null, authReady: true, status: 'local', error: cloudErrorMessage(error) }),
}));

/** Never issue a Firestore operation before authentication and access checks. */
export function getSyncUid() {
  const { user, status } = useCloudSyncStore.getState();
  return status === 'ready' && user?.uid === auth.currentUser?.uid ? user?.uid : null;
}

export function reportSyncFailure(uid, error) {
  useCloudSyncStore.getState().fail(uid, error);
}

export default useCloudSyncStore;
