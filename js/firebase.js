import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBSkmHXXa8Dxnh7ySmPxfQKN9j9mD4TshY",
  authDomain: "study-ai-33a8a.firebaseapp.com",
  projectId: "study-ai-33a8a",
  storageBucket: "study-ai-33a8a.firebasestorage.app",
  messagingSenderId: "785883965614",
  appId: "1:785883965614:web:caa44fc29c93dd6d3da53f"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
