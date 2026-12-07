// src/firebase.js
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

// Your web app's Firebase configuration
const FALLBACK_KEY = "AIzaSyBYLe-DjRl3SWMOCuV66pZ5AVkgz8by2sA";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || FALLBACK_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "linguaroll.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "linguaroll",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "linguaroll.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "97605242246",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:97605242246:web:d26bd15980dc7f33f67007"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
