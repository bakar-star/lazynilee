window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBtnx-kxztqxcxEmh0fC_QTN9WAoDVsdFA",
  authDomain: "lazy-nile.firebaseapp.com",
  projectId: "lazy-nile",
  storageBucket: "lazy-nile.firebasestorage.app",
  messagingSenderId: "634324854392",
  appId: "1:634324854392:web:128a7f03cc19b42576af8d",
  measurementId: "G-WPDSXWRCHL"
};
// Backwards-compatible alias: this file used to (incorrectly) only set SB_CONFIG,
// while core.js reads FIREBASE_CONFIG -- that mismatch kept db=null and silently
// forced local-only mode. Both names now point at the same object.
window.SB_CONFIG = window.FIREBASE_CONFIG;
