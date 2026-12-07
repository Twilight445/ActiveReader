# Firebase setup for ActiveReader

Local reading does not require Firebase or an account. To enable private cross-device synchronization, configure Firebase Authentication and publish the owner-only Firestore rules included in this repository.

## 1. Configure Firebase

1. Open the Firebase Console and select (or create) the project for ActiveReader.
2. Create a Cloud Firestore database if it does not exist.
3. Under Authentication → Sign-in method, enable Google and configure the project support email.
4. Under Authentication → Settings → Authorized domains, add the actual deployed website domain (and localhost for development).
5. Register a web app in Project settings and copy its web configuration into the six `VITE_FIREBASE_*` variables in `.env.example`. Rebuild/redeploy the web app after changing those variables.

## 2. Deploy the security rules

The app listens to three locations under `sync_users/{uid}`: the user statistics document, its `books` collection, and its `book_data` collection. All three require Firebase Authentication with the matching user UID. The rules deny anonymous access and access to other users' data.

For a dedicated ActiveReader project, use the Firebase Console → Firestore Database → Rules, paste the contents of `firestore.rules`, and publish. Alternatively, deploy the included rules with Firebase CLI:

```sh
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

If the Firebase project serves other applications, merge the `sync_users` match block into the project's existing rules instead of replacing the entire ruleset. Remove any broader allow rules covering these paths, since Firestore authorizes a request if any matching rule allows it. Never enable public read/write access to resolve permission errors.

## 3. Connect and verify

1. Open ActiveReader → Settings → Private Cloud Sync.
2. Sign in with Google. Wait for the status to become **Connected**.
3. From the library, click the sync icon to upload the books and annotations already on this device.
4. In Firestore, verify that the statistics document and the two collections appear under the user's Firebase Authentication UID. Sign in with the same Google account on the second device.
5. Book files and image galleries remain on the original device. To read a synced book on another device, reconnect the original PDF or EPUB file when prompted.

If access is denied, verify the deployed rules, the configured Firebase project ID, the provider, and the authorized domain. In Settings, click Retry connection after correcting the configuration. Local reading, progress, and activities remain usable while cloud access is unavailable.

## Legacy sync keys

Old releases used a user-entered document key without authentication. This is not proof of ownership. The new release keeps existing local books, notes, activities, and progress, but will not use the old key to access cloud records.

For data already stored locally, sign in and use the library's sync button. For cloud-only data, a Firebase administrator must verify ownership and copy the old statistics document plus its `books` and `book_data` subcollections to the verified user's UID. Do not make legacy documents publicly accessible or automatically let clients claim an arbitrary old key. Keep the old documents until the migration has been verified.

The first authenticated account is bound to the browser's existing local library. Use the same account or a separate browser profile for a different library; signing out leaves the local data available on this device.

## Local rules test

With Firebase CLI and Java installed, run the rules integration test against an isolated emulator (no live data is accessed):

```sh
firebase emulators:exec --only firestore --project demo-activereader "npm test"
```
