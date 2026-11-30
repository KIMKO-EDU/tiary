// 메신저 글 AI 정리 (Firebase Functions, 서울 지역)
// - AI 키는 Secret Manager(AI_KEY)에만 두고 브라우저로 보내지 않아요.
// - 로그인한 사용자만, 하루 DAILY_LIMIT번까지 쓸 수 있어요.
// - 글은 저장하지 않고 AI 응답만 돌려줘요.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString, defineInt } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

initializeApp();
const AI_KEY = defineSecret('AI_KEY');
const AI_PROVIDER = defineString('AI_PROVIDER', { default: 'gemini' });      // 'gemini' 또는 'claude'
const AI_MODEL = defineString('AI_MODEL', { default: '' });                   // 비우면 아래 기본값
const DAILY_LIMIT = defineInt('DAILY_LIMIT', { default: 40 });
const DEFAULT_MODEL = { gemini: 'gemini-2.5-flash', claude: 'claude-haiku-5-5' };

const SYSTEM = `너는 한국 초등학교 교사의 업무 메신저 공지를 읽고, 그 교사의 달력에 넣을 항목을 뽑는 도우미야.
규칙:
- 날짜가 있거나, 교사가 해야 할 일(제출·입력·회신·신청 등)만 뽑아. 인사말·설명·서명은 빼.
- type: 교사가 해야 할 일은 "todo", 회의·연수·상담 같은 참석 일정은 "schedule", 학교·학년 행사는 "event".
- 날짜는 오늘 날짜를 기준으로 계산해서 YYYY-MM-DD로 적어. "다음 주 수요일"처럼 상대 날짜도 계산해. 모르면 null.
- 여러 날이면 date와 endDate. 시각은 24시간 HH:MM ("3시"는 학교 일과 중이므로 15:00). 마감("까지")이면 deadline true.
- title은 20자 안팎으로 짧게, 존댓말 어미 없이. 예) "2학기 평가 결과 NEIS 입력"
- grades: 대상 학년이 적혀 있으면 숫자 배열(예: [3]), 전교·전 학년이면 [], 안 적혀 있으면 [].
- quote: 그 항목의 근거가 된 원문 한 줄을 글자 그대로 복사해 (고치지 마).
- confidence: 날짜와 내용이 분명하면 "high", 짐작이 섞이면 "mid", 많이 불확실하면 "low". 짐작한 점은 note에 짧게.
- 반드시 JSON 하나만 출력: {"items":[{"type":"todo","title":"","date":null,"endDate":null,"time":null,"endTime":null,"deadline":false,"grades":[],"quote":"","confidence":"high","note":""}]}`;

function userPrompt({ text, today, grade, classNo, school }) {
  return `오늘: ${today}\n교사: ${school || ''} ${grade ? grade + '학년' : ''} ${classNo ? classNo + '반' : ''} 담임\n\n--- 메신저 글 ---\n${text}\n--- 끝 ---`;
}

async function askGemini(model, key, prompt) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
    }),
  });
  if (!r.ok) throw new Error('gemini ' + r.status + ' ' + (await r.text()).slice(0, 300));
  const j = await r.json();
  return j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
}

async function askClaude(model, key, prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: 2500, temperature: 0.1, system: SYSTEM, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error('claude ' + r.status + ' ' + (await r.text()).slice(0, 300));
  const j = await r.json();
  return (j.content || []).map(c => c.text || '').join('');
}

function parseJson(s) {
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no json');
  const o = JSON.parse(s.slice(a, b + 1));
  return Array.isArray(o.items) ? o.items.slice(0, 60) : [];
}

export const organizeMessage = onCall({ region: 'asia-northeast3', secrets: [AI_KEY], timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 }, async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', '로그인이 필요해요');
  const { text, today, grade, classNo, school } = req.data || {};
  if (typeof text !== 'string' || !text.trim()) throw new HttpsError('invalid-argument', '글이 비었어요');
  if (text.length > 8000) throw new HttpsError('invalid-argument', '글이 너무 길어요 (8000자까지)');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) throw new HttpsError('invalid-argument', 'today');

  // 하루 사용 횟수 (서울 날짜 기준)
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const ref = getFirestore().doc(`usage/${req.auth.uid}_${day}`);
  const used = await getFirestore().runTransaction(async tx => {
    const s = await tx.get(ref);
    const n = (s.exists ? s.data().n : 0) + 1;
    if (n > DAILY_LIMIT.value()) return -1;
    tx.set(ref, { n, at: FieldValue.serverTimestamp() }, { merge: true });
    return n;
  });
  if (used < 0) throw new HttpsError('resource-exhausted', '오늘 AI 정리 횟수를 다 썼어요');

  const provider = AI_PROVIDER.value() === 'claude' ? 'claude' : 'gemini';
  const model = AI_MODEL.value() || DEFAULT_MODEL[provider];
  const prompt = userPrompt({ text, today, grade: Number(grade) || null, classNo: Number(classNo) || null, school: String(school || '').slice(0, 40) });
  try {
    const out = provider === 'claude' ? await askClaude(model, AI_KEY.value(), prompt) : await askGemini(model, AI_KEY.value(), prompt);
    return { items: parseJson(out), provider, used };
  } catch (e) {
    console.error(e.message);
    throw new HttpsError('internal', 'AI가 답하지 못했어요');
  }
});
