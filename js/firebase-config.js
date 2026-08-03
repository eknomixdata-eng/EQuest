// ---------------------------------------------------------------------
// Firebase configuration
// ---------------------------------------------------------------------
// Replace the placeholders below with the values from:
//   Firebase Console -> Project settings -> General -> Your apps -> SDK setup
// The app runs fully offline against IndexedDB even if this is left
// unconfigured (isConfigured() below will simply return false and the
// sync layer will stay dormant, showing "Local only" in the topbar).
const firebaseConfig = {
  apiKey: "REPLACE_WITH_API_KEY",
  authDomain: "REPLACE_WITH_PROJECT.firebaseapp.com",
  projectId: "REPLACE_WITH_PROJECT_ID",
  storageBucket: "REPLACE_WITH_PROJECT.appspot.com",
  messagingSenderId: "REPLACE_WITH_SENDER_ID",
  appId: "REPLACE_WITH_APP_ID"
};

export function isConfigured() {
  return !Object.values(firebaseConfig).some((v) => String(v).startsWith('REPLACE_WITH'));
}

let _app = null, _auth = null, _db = null, _storage = null;

/**
 * Lazily loads the Firebase SDK from CDN and initializes it.
 * Returns null (never throws) when firebaseConfig has not been filled in,
 * so the rest of the app can run in local-only mode.
 */
export async function getFirebase() {
  if (!isConfigured()) return null;
  if (_app) return { app: _app, auth: _auth, db: _db, storage: _storage };

  const [{ initializeApp }, authMod, fsMod, storeMod] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js")
  ]);

  _app = initializeApp(firebaseConfig);
  _auth = authMod.getAuth(_app);
  _db = fsMod.initializeFirestore(_app, {
    localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() })
  });
  _storage = storeMod.getStorage(_app);

  return { app: _app, auth: _auth, db: _db, storage: _storage, mods: { authMod, fsMod, storeMod } };
}
