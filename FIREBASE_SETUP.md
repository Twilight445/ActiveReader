# Firebase Setup Guide for SocSci Flow

ActiveReader uses a sync key as a Firestore document path. Anyone with database access can supply a path. Use a dedicated development project with disposable data when testing this flow. Production per-user access requires Firebase Authentication and owner-scoped security rules.

## Step 1: Create Project
1. Go to [Firebase Console](https://console.firebase.google.com/).
2. Click **"Add project"**.
3. Name it `socsci-flow` (or anything you like).
4. Disable Google Analytics (not needed).
5. Click **Create Project**.

## Step 2: Enable Database (Firestore)
1. In the left sidebar, click **Build** -> **Firestore Database**.
2. Click **Create Database**.
3. Choose location (default is fine).
4. For temporary development testing, select **Test Mode** in the dedicated development project. Its open rules expire. Keep production database access restricted.

## Step 3: Get API Keys
1. In the Project Overview (gear icon ⚙️ next to "Project Overview"), click **Project settings**.
2. Scroll down to **"Your apps"**.
3. Click the **Web icon (`</>`)**.
4. Register app nickname: `SocSci Web`.
5. You will see a code block like `const firebaseConfig = { ... };`.
6. **COPY** only the object content inside the brackets.

## Step 4: Connect to App
Set the six `VITE_FIREBASE_*` variables listed in the README to the values from your Firebase web app configuration. Restart Vite or rebuild the deployment after changing them.

## Step 5: Test It
1. Open your app.
2. Go to **Settings**.
3. Enter a **Sync Key** (e.g., `my-test-key`).
4. Read a book or change your XP.
5. In Firebase Console, go to **Firestore Database** -> **Data**. 
6. You should see a new collection `sync_users` appear with your data!
