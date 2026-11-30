# 함께 들어 있는 라이브러리

학교망에서 외부 CDN이 막혀도 동작하도록 라이브러리를 저장소에 함께 넣었어요.

| 파일 | 라이브러리 | 버전 | 라이선스 |
|---|---|---|---|
| `pdf.min.mjs`, `pdf.worker.min.mjs` | [pdf.js](https://github.com/mozilla/pdf.js) | 4.10.38 | Apache-2.0 (`pdfjs-LICENSE.txt`) |
| `firebase.js` | [Firebase JS SDK](https://github.com/firebase/firebase-js-sdk) (app·auth·firestore만 묶음) | 13.4.0 | Apache-2.0 |

`firebase.js`는 아래처럼 만들었어요(필요할 때 다시 만들기).

```sh
npm i firebase@13.4.0 esbuild
cat > fb-entry.js <<'X'
export { initializeApp } from 'firebase/app';
export { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged } from 'firebase/auth';
export { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, writeBatch, serverTimestamp } from 'firebase/firestore';
X
npx esbuild fb-entry.js --bundle --format=esm --minify --target=es2020 --outfile=public/vendor/firebase.js
```
