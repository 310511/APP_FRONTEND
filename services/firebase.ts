import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  OAuthProvider,
} from "firebase/auth";
import Constants from "expo-constants";

/* --------------------------------------------------
   Read Firebase config safely from Expo env
-------------------------------------------------- */
const getConfigValue = (key: string): string => {
  const expoExtraValue = Constants.expoConfig?.extra?.[key];
  if (typeof expoExtraValue === "string" && expoExtraValue.trim() !== "") {
    return expoExtraValue;
  }

  const envValue = process.env[key];
  if (typeof envValue === "string" && envValue.trim() !== "") {
    return envValue;
  }

  const manifestValue = (Constants.manifest as any)?.extra?.[key];
  if (typeof manifestValue === "string" && manifestValue.trim() !== "") {
    return manifestValue;
  }

  return "";
};

/* --------------------------------------------------
   Firebase config
-------------------------------------------------- */
const firebaseConfig = {
  apiKey:
    getConfigValue("EXPO_PUBLIC_FIREBASE_API_KEY") ||
    "AIzaSyDBo7cnGRmuDa-zT2wV413pwSpY5HbZnVI",
  authDomain:
    getConfigValue("EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN") ||
    "gingr-13c0c.firebaseapp.com",
  projectId:
    getConfigValue("EXPO_PUBLIC_FIREBASE_PROJECT_ID") || "gingr-13c0c",
  storageBucket:
    getConfigValue("EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET") ||
    "gingr-13c0c.firebasestorage.app",
  messagingSenderId:
    getConfigValue("EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID") ||
    "471244536424",
  appId:
    getConfigValue("EXPO_PUBLIC_FIREBASE_APP_ID") ||
    "1:471244536424:web:028901627db4e7932b99dd",
  databaseURL:
    getConfigValue("EXPO_PUBLIC_FIREBASE_DATABASE_URL") ||
    "https://gingr-13c0c-default-rtdb.asia-southeast1.firebasedatabase.app/",
};

/* --------------------------------------------------
   Validation
-------------------------------------------------- */
export const isFirebaseEnabled =
  !!firebaseConfig.apiKey &&
  !!firebaseConfig.authDomain &&
  !!firebaseConfig.projectId;

/* --------------------------------------------------
   Initialize Firebase App (once)
-------------------------------------------------- */
let app: FirebaseApp;

if (getApps().length === 0) {
  app = initializeApp(firebaseConfig);
  console.log("✅ Firebase app initialized");
} else {
  app = getApps()[0];
}

/* --------------------------------------------------
   Initialize Firebase Auth
   Note: getAuth() automatically handles persistence in React Native
-------------------------------------------------- */
let authInstance: Auth | null = null;

const getAuthInstance = (): Auth => {
  if (authInstance) {
    return authInstance;
  }

  // getAuth() automatically handles persistence for both web and React Native
  authInstance = getAuth(app);
  console.log("✅ Firebase auth initialized");
  return authInstance;
};

// Initialize auth instance
authInstance = getAuthInstance();

/* --------------------------------------------------
   Export functions for getting auth and app
-------------------------------------------------- */
export const getFirebaseAuth = (): Auth => {
  if (!authInstance) {
    authInstance = getAuthInstance();
  }
  return authInstance;
};

export const getFirebaseApp = (): FirebaseApp => {
  return app;
};

/* --------------------------------------------------
   OAuth Providers
-------------------------------------------------- */
let googleProvider: GoogleAuthProvider | null = null;
let appleProvider: OAuthProvider | null = null;

export const getGoogleProvider = (): GoogleAuthProvider => {
  if (!googleProvider) {
    googleProvider = new GoogleAuthProvider();
  }
  return googleProvider;
};

export const getAppleProvider = (): OAuthProvider => {
  if (!appleProvider) {
    appleProvider = new OAuthProvider("apple.com");
  }
  return appleProvider;
};

/* --------------------------------------------------
   Export app and auth (for backward compatibility)
-------------------------------------------------- */
export const auth = authInstance;
export const firebaseApp = app;

export default {
  app: firebaseApp,
  auth: authInstance,
  isEnabled: isFirebaseEnabled,
};