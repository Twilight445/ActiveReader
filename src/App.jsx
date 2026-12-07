import React, { useEffect } from 'react';
import useAppStore from './store/useAppStore';
import useCloudSyncStore from './store/useCloudSyncStore';
import { auth } from './firebase';
import { onAuthStateChanged } from 'firebase/auth';
import Dashboard from './components/dashboard/Dashboard';
const BookViewer = React.lazy(() => import('./components/reader/BookViewer'));
const EpubViewer = React.lazy(() => import('./components/reader/EpubViewer'));

function App() {
  const currentScreen = useAppStore((state) => state.currentScreen);
  const activeBook = useAppStore((state) => state.activeBook);
  const uid = useCloudSyncStore(state => state.user?.uid);
  const attempt = useCloudSyncStore(state => state.attempt);
  const shouldConnect = useCloudSyncStore(state => ['connecting', 'ready'].includes(state.status));
  const initializeSync = useAppStore((state) => state.initializeSync);

  // A saved legacy sync key never starts unauthenticated Firestore requests.
  useEffect(() => {
    return onAuthStateChanged(auth, useCloudSyncStore.getState().setUser, useCloudSyncStore.getState().authFailed);
  }, []);

  useEffect(() => {
    if (uid && shouldConnect) return initializeSync(uid);
  }, [uid, shouldConnect, attempt, initializeSync]);

  // Determine which reader to show based on book format
  const renderReader = () => {
    if (activeBook?.format === 'EPUB') {
      return <EpubViewer key={activeBook.id} />;
    }
    return <BookViewer key={activeBook?.id} />;
  };

  return (
    <div className="App">
      {currentScreen === 'DASHBOARD' ? (
        <Dashboard />
      ) : (
        <React.Suspense fallback={<p role="status" className="p-4">Opening reader…</p>}>{renderReader()}</React.Suspense>
      )}
    </div>
  );
}

export default App;
