import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from 'firebase/firestore';

// Running npm test never contacts production Firestore. Run under the emulator
// to verify the actual rules with simulated authenticated and guest requests.
test('Firestore permits the owner and denies guests and other accounts', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-activereader',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  try {
    const owner = env.authenticatedContext('reader-one').firestore();
    const other = env.authenticatedContext('reader-two').firestore();
    const guest = env.unauthenticatedContext().firestore();
    for (const path of ['sync_users/reader-one', 'sync_users/reader-one/books/book1', 'sync_users/reader-one/book_data/book1_questions']) {
      await assertSucceeds(setDoc(doc(owner, path), { test: true }));
      await assertSucceeds(getDoc(doc(owner, path)));
      await assertFails(getDoc(doc(guest, path)));
      await assertFails(getDoc(doc(other, path)));
      await assertFails(setDoc(doc(other, path), { test: false }));
      await assertFails(deleteDoc(doc(guest, path)));
    }
    for (const path of ['sync_users/reader-one/books', 'sync_users/reader-one/book_data']) {
      await assertSucceeds(getDocs(collection(owner, path)));
      await assertFails(getDocs(collection(other, path)));
      await assertFails(getDocs(collection(guest, path)));
    }
    await assertFails(getDocs(collection(owner, 'sync_users')));
    await assertFails(setDoc(doc(owner, 'sync_users/reader-one/other/document'), { test: true }));
    await assertSucceeds(deleteDoc(doc(owner, 'sync_users/reader-one/books/book1')));
  } finally {
    await env.cleanup();
  }
});
