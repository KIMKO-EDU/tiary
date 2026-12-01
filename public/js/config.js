// Firebase 설정값
// Firebase 콘솔 → 프로젝트 설정 → 내 앱(웹) → "SDK 설정 및 구성"의 값을 그대로 붙여 넣으세요.
// 값이 비어 있으면 앱은 "체험 모드"로 동작해요(이 브라우저에만 저장, 로그인 없음).
export const firebaseConfig = {
  apiKey: "AIzaSyCy7WR2p1-Pb5eEjLYGsjruNe4rkfz8ZJI",
  authDomain: "diary-419ac.firebaseapp.com",
  projectId: "diary-419ac",
  storageBucket: "diary-419ac.firebasestorage.app",
  messagingSenderId: "115887298258",
  appId: "1:115887298258:web:0d70da5370b463539dff0b",
  measurementId: "G-2GCK3PRBCH"
};

export const FIREBASE_READY = !!(firebaseConfig.apiKey && firebaseConfig.projectId);
export const AI_ENABLED = false;
export const FUNCTIONS_REGION = 'asia-northeast3';
