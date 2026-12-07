import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localDb } from '../services/db';
import { db } from '../firebase';
import { collection, doc, setDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove } from 'firebase/firestore';
import useCloudSyncStore, { getSyncUid, reportSyncFailure, cloudErrorMessage } from './useCloudSyncStore';

import { favoriteKey } from '../services/notebookActivities';

const itemKey = (type, item) => type === 'questions' ? favoriteKey(item) : String(item.id);

function syncItemChange(type, items, removed) {
  const [item] = items;
  const syncId = getSyncUid();
  if (!syncId || item?.bookId == null) return;
  const bookId = String(item.bookId);
  const ref = doc(db, 'sync_users', syncId, 'book_data', bookId + '_' + type);
  const keys = items.map(entry => itemKey(type, entry));
  // Keep a deletion marker so another device's cached copy cannot restore the item.
  void setDoc(ref, {
    type, bookId,
    items: removed ? arrayRemove(...items) : arrayUnion(...items),
    removedKeys: removed ? arrayUnion(...keys) : arrayRemove(...keys)
  }, { merge: true }).catch(error => reportSyncFailure(syncId, error));
}

const progressTimers = new Map();

function queueProgressSync(book, getState) {
  const syncId = getSyncUid();
  if (!syncId) return;
  const bookId = String(book.id);
  clearTimeout(progressTimers.get(bookId));
  progressTimers.set(bookId, setTimeout(() => {
    progressTimers.delete(bookId);
    if (getSyncUid() !== syncId ||
        !getState().library.some(entry => String(entry.id) === bookId)) return;
    const { progress, totalPages, epubLocation, lastRead } = book;
    const fields = { progress: progress ?? null, totalPages: totalPages ?? 0, lastRead };
    // A book added offline may not have a cloud document yet.
    for (const key of ['title', 'type', 'format', 'url']) {
      if (book[key] !== undefined) fields[key] = book[key];
    }
    if (epubLocation != null) Object.assign(fields, { epubLocation });
    void setDoc(doc(db, 'sync_users', syncId, 'books', bookId), fields, { merge: true })
      .catch(error => reportSyncFailure(syncId, error));
  }, 400));
}

const useAppStore = create(
  persist(
    (set, get) => ({
      // State
      xp: 0,
      level: 1,
      streak: 1,
      lastActiveDate: new Date().toISOString(),
      darkMode: false,
      currentScreen: 'DASHBOARD',
      activeBook: null,
      library: [],

      // Arrays - EXPLICITLY INITIALIZED
      mistakes: [],
      favorites: [],
      highlights: [],
      userSummaries: [],
      bookmarks: [], // [{ bookId, page, timestamp }]
      gallery: [],
      isActivityOpen: false,
      addToGallery: (item) => set((state) => ({
        gallery: [{ ...item, bookId: item.bookId || state.activeBook?.id?.toString() }, ...state.gallery]
      })),
      toggleBookmark: (bookId, page, epubLocation = null) => set((state) => {
        const exists = state.bookmarks.find(b =>
          b.bookId === bookId && (page ? b.page === page : b.epubLocation === epubLocation)
        );
        if (exists) {
          return {
            bookmarks: state.bookmarks.filter(b =>
              !(b.bookId === bookId && (page ? b.page === page : b.epubLocation === epubLocation))
            )
          };
        } else {
          return { bookmarks: [...state.bookmarks, { bookId, page, epubLocation, timestamp: Date.now() }] };
        }
      }),
      updateGalleryImage: (id, url, status = 'success') => set((state) => ({
        gallery: state.gallery.map(img => img.id === id ? { ...img, url, status } : img)
      })),
      deleteFromGallery: (id) => set((state) => ({
        gallery: state.gallery.filter(img => img.id !== id)
      })),

      // Loading states
      isUploading: false,
      isSyncing: false, // <--- New State

      // ... (Keep Actions: setScreen, toggleActivity, etc.) ...
      setScreen: (screen) => set({ currentScreen: screen, isActivityOpen: false }),
      toggleActivity: (isOpen) => set({ isActivityOpen: isOpen }),
      toggleDarkMode: () => set((state) => ({ darkMode: !state.darkMode })),

      // ... (Keep addXP) ...
      addXP: (amount) => {
        set((state) => {
          const newXP = state.xp + amount;
          const newLevel = Math.floor(newXP / 100) + 1;
          return { xp: newXP, level: newLevel };
        });
        get().saveUserDataToCloud();
      },

      addMistake: (q) => {
        const bookId = get().activeBook?.id?.toString();
        set(s => ({ mistakes: [...s.mistakes, { ...q, bookId: q.bookId || bookId }] }));
        get().saveUserDataToCloud();
      },
      resolveMistake: (q) => { set(s => ({ mistakes: s.mistakes.filter(m => m.question !== q) })); get().saveUserDataToCloud(); },
      toggleFavorite: (i) => {
        const incoming = { ...i, bookId: i.bookId ?? get().activeBook?.id?.toString() };
        const key = favoriteKey(incoming);
        const existing = get().favorites.find(item => favoriteKey(item) === key);
        set(state => ({ favorites: existing
          ? state.favorites.filter(item => favoriteKey(item) !== key)
          : [...state.favorites, incoming] }));
        syncItemChange('questions', [existing || incoming], !!existing);
      },

      addMultipleFavorites: (items) => {
        const bookId = get().activeBook?.id?.toString();
        const additions = [];
        set(state => {
          const newFavs = [...state.favorites];
          items.forEach(item => {
            const id = favoriteKey(item, bookId);
            if (!newFavs.some(f => favoriteKey(f) === id)) {
              const favorite = { ...item, bookId: item.bookId || bookId };
              newFavs.push(favorite);
              additions.push(favorite);
            }
          });
          return { favorites: newFavs };
        });
        syncItemChange("questions", additions, false);
      },

      // --- 1. LOCAL UPLOAD (Offline) ---
      addBookToLibrary: async (file) => {
        const bookId = Date.now();
        const isEpub = file.name.toLowerCase().endsWith('.epub');
        const format = isEpub ? 'EPUB' : 'PDF';
        try {
          await localDb.saveBookFile(format, bookId, file);
          const newBook = {
            id: bookId,
            title: file.name,
            type: 'LOCAL',
            format,
            progress: isEpub ? null : 1,
            epubLocation: isEpub ? null : undefined,
            totalPages: 0,
            lastRead: new Date().toISOString()
          };
          set((state) => ({ library: [newBook, ...state.library], activeBook: { ...newBook, fileData: file }, currentScreen: 'READER' }));

          // Sync with Cloud
          const syncId = getSyncUid();
          if (syncId) {
            get().saveUserDataToCloud(bookId.toString());
          }
        } catch (error) { console.error('Failed to save book locally:', error); alert("Local storage full."); }
      },

      // --- 2. CLOUD REGISTRATION (Metadata Only) ---
      uploadToCloud: async (file) => {
        const syncId = getSyncUid();
        if (!syncId) { alert('Connect your Google account in Settings before syncing. You can still add the book locally.'); return; }

        set({ isUploading: true });
        try {
          // 1. Save File Locally (since we can't use Cloud Storage)
          const bookId = Date.now().toString();
          const format = file.name.toLowerCase().endsWith('.epub') ? 'EPUB' : 'PDF';
          await localDb.saveBookFile(format, bookId, file);

          // 2. Create Book Object
          const newBook = {
            id: bookId,
            title: file.name,
            type: 'LOCAL', // Treat as local so we look in IDB
            format,
            url: null,
            progress: 1,
            totalPages: 0,
            lastRead: new Date().toISOString()
          };

          // Open the locally saved file immediately, even if the network fails.
          set((state) => ({
            library: [newBook, ...state.library],
            activeBook: { ...newBook, fileData: file },
            currentScreen: 'READER',
            isUploading: false
          }));

          void get().saveUserDataToCloud(bookId);
        } catch (error) {
          console.error('Local book registration failed:', error);
          alert('Could not save the book locally. Check available browser storage.');
          set({ isUploading: false });
        }
      },

      // --- 3. SYNC LOGIC (Firestore) ---
      syncCloudLibrary: async () => {
        const state = get();
        const syncId = getSyncUid();
        if (!syncId) { alert('Cloud sync is not connected. Open Settings to connect or retry.'); return; }

        set({ isSyncing: true });
        try {
          // 1. Sync User Stats
          await get().saveUserDataToCloud(undefined, true);

          // 2. Sync ALL Books
          const books = state.library;
          console.log(`Syncing ${books.length} books...`);

          for (const book of books) {
            if (getSyncUid() !== syncId) throw new Error('Cloud connection changed');
            await get().saveUserDataToCloud(book.id.toString(), true);
          }

          set({ isSyncing: false });
          alert(`Full Sync Completed! (${books.length} books synced)`);
        } catch (e) {
          set({ isSyncing: false });
          alert(useCloudSyncStore.getState().error || cloudErrorMessage(e));
        }
      },

      initializeSync: (syncId) => {
        if (!syncId) return () => { };

        let closed = false;
        const subscriptions = [];
        const confirmed = new Set();
        const stop = () => {
          closed = true;
          subscriptions.forEach(unsubscribe => unsubscribe());
        };
        const isCurrent = () => !closed && useCloudSyncStore.getState().user?.uid === syncId;
        const confirm = (name, snapshot) => {
          if (!isCurrent() || snapshot.metadata.fromCache) return;
          confirmed.add(name);
          if (confirmed.size === 3) useCloudSyncStore.getState().markReady(syncId);
        };
        const onFailure = (error) => {
          if (!isCurrent()) return;
          stop();
          reportSyncFailure(syncId, error);
        };

        // Listener for Books
        subscriptions.push(onSnapshot(collection(db, "sync_users", syncId, "books"), { includeMetadataChanges: true }, (snapshot) => {
          if (!isCurrent() || snapshot.metadata.fromCache) return;
          confirm('books', snapshot);
          const cloudBooks = [];
          snapshot.forEach(doc => cloudBooks.push({ ...doc.data(), id: doc.id }));

          if (cloudBooks.length === 0) return;

          set(state => {
            const newLib = [...state.library];
            let incomingHighlights = [];
            let incomingSummaries = [];
            let incomingFavorites = [];


            cloudBooks.forEach(cBook => {
              const cId = cBook.id.toString();
              // Extract arrays (gallery excluded to prevent size limit errors)
              if (cBook.highlights) incomingHighlights.push(...cBook.highlights);
              if (cBook.summaries) incomingSummaries.push(...cBook.summaries);
              if (cBook.questions) incomingFavorites.push(...cBook.questions);

              // Find strict match by ID or fuzzy match by Title
              const existingIdx = newLib.findIndex(b => b.id.toString() === cId);

              if (existingIdx >= 0) {
                const existing = newLib[existingIdx];
                // A delayed server snapshot must not move the reader backwards.
                const newerLocal = (existing.lastRead || '') >= (cBook.lastRead || '');
                const localProgress = newerLocal ? { progress: existing.progress, totalPages: existing.totalPages, epubLocation: existing.epubLocation, lastRead: existing.lastRead } : {};
                newLib[existingIdx] = { ...existing, ...cBook, ...localProgress, id: existing.id, fileData: existing.fileData };
              } else {
                newLib.push(cBook);
              }
            });

            // Merge & Dedupe function using Maps for O(N) performance
            const dedupeById = (arr) => Array.from(new Map(arr.map(item => [item.id, item])).values());
            const dedupeFavorites = (arr) => Array.from(new Map(arr.map(item => [favoriteKey(item), item])).values());

            const mergedHighlights = dedupeById([...state.highlights, ...incomingHighlights]);
            const mergedSummaries = dedupeById([...state.userSummaries, ...incomingSummaries]);
            const mergedFavorites = dedupeFavorites([...state.favorites, ...incomingFavorites]);

            // Final Book Deduplication
            const uniqueLib = dedupeById(newLib);

            return {
              library: uniqueLib,
              highlights: mergedHighlights,
              userSummaries: mergedSummaries,
              favorites: mergedFavorites
              // gallery remains local-only to prevent size issues
            };
          });
        }, onFailure));

        // Listener for Book Data Subcollections (to bypass 1MB limit)
        subscriptions.push(onSnapshot(collection(db, "sync_users", syncId, "book_data"), { includeMetadataChanges: true }, (snapshot) => {
          if (!isCurrent() || snapshot.metadata.fromCache) return;
          confirm('data', snapshot);
          if (snapshot.empty) return;

          set(state => {
            let incomingHighlights = [];
            let incomingSummaries = [];
            let incomingFavorites = [];

            const deleted = new Set();
            const marker = (type, bookId, key) => JSON.stringify([type, String(bookId), key]);
            const visible = (type, item) => !deleted.has(marker(type, item.bookId, itemKey(type, item)));
            snapshot.forEach(docSnap => {
              const data = docSnap.data();
              for (const key of data.removedKeys || []) deleted.add(marker(data.type, data.bookId, key));
              if (data.type === 'highlights' && data.items) incomingHighlights.push(...data.items);
              if (data.type === 'summaries' && data.items) incomingSummaries.push(...data.items);
              if (data.type === 'questions' && data.items) incomingFavorites.push(...data.items);
            });

            const dedupeById = (arr) => Array.from(new Map(arr.map(item => [item.id, item])).values());
            const dedupeFavorites = (arr) => Array.from(new Map(arr.map(item => [favoriteKey(item), item])).values());

            return {
              highlights: dedupeById([...state.highlights, ...incomingHighlights].filter(item => visible("highlights", item))),
              userSummaries: dedupeById([...state.userSummaries, ...incomingSummaries].filter(item => visible("summaries", item))),
              favorites: dedupeFavorites([...state.favorites, ...incomingFavorites].filter(item => visible("questions", item)))
            };
          });
        }, onFailure));

        // Listener for User Stats
        subscriptions.push(onSnapshot(doc(db, "sync_users", syncId), { includeMetadataChanges: true }, (docSnap) => {
          if (!isCurrent() || docSnap.metadata.fromCache) return;
          confirm('stats', docSnap);
          if (docSnap.exists()) {
            const data = docSnap.data();
            set(state => {
              if (data.xp > state.xp) return { xp: data.xp, level: data.level, streak: data.streak };
              return {};
            });
          }
        }, onFailure));

        return stop;
      },

      saveUserDataToCloud: async (targetBookId, reportFailure = false) => {
        const state = get();
        const syncId = getSyncUid();
        if (!syncId) {
          if (reportFailure) throw new Error('Cloud sync is not connected');
          return;
        }

        try {
          // Save Stats
          await setDoc(doc(db, "sync_users", syncId), {
            xp: state.xp,
            level: state.level,
            streak: state.streak,
            lastActive: new Date().toISOString()
          }, { merge: true });

          // Save Book Data
          const bookId = targetBookId?.toString() || (state.activeBook ? state.activeBook.id.toString() : null);
          if (bookId) {
            if (getSyncUid() !== syncId) throw new Error('Cloud connection changed');
            const bookMeta = get().library.find(b => b.id.toString() === bookId);
            if (!bookMeta) return;

            const cleanBook = Object.fromEntries(Object.entries(bookMeta).filter(([key, value]) => key !== 'fileData' && value !== undefined));

            // Prepare data for sync (excluding arrays to prevent 1MB limit)
            const bookData = {
              ...cleanBook,
              highlights: null,
              summaries: null,
              questions: null,
              lastRead: bookMeta.lastRead || new Date().toISOString()
            };
            

            await setDoc(doc(db, "sync_users", syncId, "books", bookId), bookData, { merge: true });

            // Save arrays in separate documents
            const highlights = state.highlights.filter(h => h.bookId?.toString() === bookId);
            if (highlights.length > 0) {
              await setDoc(doc(db, "sync_users", syncId, "book_data", `${bookId}_highlights`), { type: 'highlights', bookId, items: arrayUnion(...highlights) }, { merge: true });
            }

            const summaries = state.userSummaries.filter(s => s.bookId?.toString() === bookId);
            if (summaries.length > 0) {
              await setDoc(doc(db, "sync_users", syncId, "book_data", `${bookId}_summaries`), { type: 'summaries', bookId, items: arrayUnion(...summaries) }, { merge: true });
            }

            const questions = state.favorites.filter(f => f.bookId?.toString() === bookId);
            if (questions.length > 0) {
              await setDoc(doc(db, "sync_users", syncId, "book_data", `${bookId}_questions`), { type: 'questions', bookId, items: arrayUnion(...questions) }, { merge: true });
            }

            console.log(`Cloud Sync Success for Book: ${bookId} (Chunked Data)`);
          }
        } catch (e) {
          reportSyncFailure(syncId, e);
          if (reportFailure) throw e;
          // Enhanced error handling for size limit
          if (e.message && e.message.includes('exceeds the maximum allowed size')) {
            console.error('Cloud Sync Error: Document too large. Try removing some favorites or highlights.');
            // Don't throw - fail silently to not break user experience
          }
        }
      },

      // --- OPEN BOOK ---
      openBook: async (bookId) => {
        const state = get();
        const book = state.library.find(b => b.id === bookId);

        if (book) {
          set({ currentScreen: 'READER', activeBook: { ...book, fileData: null } });
          if (book.type === 'CLOUD') {
            set({ activeBook: book });
          } else {
            const storagePrefix = book.format === 'EPUB' ? 'epub' : 'pdf';
            const fileBlob = await localDb.getBookFile(storagePrefix, bookId).catch(() => null);
            if (get().activeBook?.id !== bookId || get().currentScreen !== 'READER') return;
            if (fileBlob) set({ activeBook: { ...book, fileData: fileBlob } });
            else {
              // Local file missing strategy: Don't boot to dashboard.
              // Set flag so BookViewer can show recovery UI.
              set({ activeBook: { ...book, fileData: null, isMissingFile: true } });
            }
          }
        }
      },

      recoverLocalBook: async (file) => {
        const state = get();
        const bookId = state.activeBook?.id;
        if (!bookId) return;

        try {
          const storagePrefix = state.activeBook?.format === 'EPUB' ? 'epub' : 'pdf';
          await localDb.saveBookFile(storagePrefix, bookId, file);
          set({ activeBook: { ...state.activeBook, fileData: file, isMissingFile: false } });
        } catch (e) {
          alert("Recovery failed: " + e.message);
        }
      },

      deleteBook: async (bookId) => {
        clearTimeout(progressTimers.get(String(bookId)));
        progressTimers.delete(String(bookId));
        const state = get();
        const book = state.library.find(b => b.id === bookId);

        // 1. Delete Local File
        if (book && book.type === 'LOCAL') {
          const storagePrefix = book.format === 'EPUB' ? 'epub' : 'pdf';
          await localDb.deleteBookFile(storagePrefix, bookId);
        }

        // 2. Delete from Cloud (Firestore)
        const syncId = getSyncUid();
        if (syncId) {
          try {
            // Delete Book Metadata
            await deleteDoc(doc(db, "sync_users", syncId, "books", bookId.toString()));
            console.log(`Deleted book ${bookId} from Cloud.`);
          } catch (e) {
            reportSyncFailure(syncId, e);
          }
        }

        // 3. Update State
        set((state) => ({
          library: state.library.filter(b => b.id !== bookId),
          activeBook: null
        }));
      },

      // ... (Keep mistakes, highlights, userSummaries, etc.) ...
      updateBookProgress: (page, total, epubLocation) => {
        const state = get();
        if (!state.activeBook) return;
        const progress = page == null ? state.activeBook.progress : page;
        const totalPages = total || state.activeBook.totalPages;
        const location = epubLocation === undefined ? state.activeBook.epubLocation : epubLocation;
        if (progress === state.activeBook.progress && totalPages === state.activeBook.totalPages && location === state.activeBook.epubLocation) return;
        const updatedBook = {
          ...state.activeBook,
          progress, totalPages, epubLocation: location,
          lastRead: new Date().toISOString()
        };
        const updatedLibrary = state.library.map(b => String(b.id) === String(updatedBook.id)
          ? { ...b, progress: updatedBook.progress, totalPages: updatedBook.totalPages, epubLocation: updatedBook.epubLocation, lastRead: updatedBook.lastRead }
          : b);
        set({ activeBook: updatedBook, library: updatedLibrary });
        queueProgressSync(updatedBook, get);
      },

      updateBookStructure: (structure) => {
        set((state) => {
          if (!state.activeBook) return {};
          const updatedBook = { ...state.activeBook, structure };
          const updatedLibrary = state.library.map(b => String(b.id) === String(updatedBook.id) ? { ...b, structure } : b);
          return { activeBook: updatedBook, library: updatedLibrary };
        });
        get().saveUserDataToCloud();
      },
      addHighlight: (text, color, page, bookId, rect) => { set((state) => ({ highlights: [...state.highlights, { id: Date.now(), bookId, text, color, page, rect, date: new Date().toISOString() }] })); get().saveUserDataToCloud(bookId); },
      deleteHighlight: (id) => {
        const item = get().highlights.find(entry => entry.id === id);
        if (!item) return;
        set(state => ({ highlights: state.highlights.filter(entry => entry.id !== id) }));
        syncItemChange('highlights', [item], true);
      },
      addUserSummary: (summary, page, bookId) => { set((state) => ({ userSummaries: [...state.userSummaries, { id: Date.now(), bookId, summary, page, date: new Date().toISOString() }] })); get().saveUserDataToCloud(bookId); },
      deleteUserSummary: (id) => {
        const item = get().userSummaries.find(entry => entry.id === id);
        if (!item) return;
        set(state => ({ userSummaries: state.userSummaries.filter(entry => entry.id !== id) }));
        syncItemChange('summaries', [item], true);
      },
    }),
    {
      name: 'socsci-storage',
      partialize: (state) => ({
        library: state.library, xp: state.xp, level: state.level, mistakes: state.mistakes, favorites: state.favorites, highlights: state.highlights, userSummaries: state.userSummaries, bookmarks: state.bookmarks, gallery: state.gallery
      }),
    }
  )
);

export default useAppStore;
