// 시작점: 로그인 → 머리줄 → 화면 바꾸기(#today, #timetable, #settings)
import { $, esc, toast, ICON } from './ui.js';
import { state, watchAuth, signIn, inAppBrowser, preloadAuth } from './store.js';
import { firebaseConfig } from './config.js';
import * as dashboard from './views/dashboard.js';
import * as timetable from './views/timetable.js';
import * as settings from './views/settings.js';
import * as journal from './views/journal.js';
import * as budget from './views/budget.js';
import * as notes from './views/notes.js';
import * as lessons from './views/lessons.js';
import * as tools from './views/tools.js';
import { startFormsBridge } from './formsbridge.js';
import * as roomView from './views/room.js';
import { startRoom, uncheckedMine, isOwner } from './room.js';
import { subscribe } from './store.js';
import { today } from './dates.js';

const ROUTES = { today: dashboard, timetable, settings, journal, budget, notes, lessons, tools, room: roomView, forms: { render() {} } };
const NAV = [
  ['today', '오늘'], ['timetable', '시간표'], ['journal', '학급일지'], ['lessons', '교과일지'], ['notes', '노트'],
  ['tools', '교실 도구'], ['forms', '서류출력실'], ['budget', '예산'], ['room', '학년 방'], ['settings', '설정'],
];
let cleanup = null;

function shell() {
  document.body.innerHTML = `
    <header class="top"><div class="top-in">
      <a class="logo" href="#today">우리반 다이어리</a>
      <nav class="nav" aria-label="주 메뉴">
        ${NAV.map(([k, l, s]) => k === 'soon' ? `<span class="soon" title="${s}에서 만들어요">${l}<small>${s}</small></span>`
            : `<a href="#${k}" data-nav="${k}">${l}${k === 'room' ? '<span class="badge" id="roomBadge" hidden></span>' : ''}</a>`).join('')}
      </nav>
      <div class="me">
        ${state.mode === 'local' ? '<span class="mode-badge" title="이 브라우저에만 저장돼요">체험 모드</span>' : ''}
        ${state.user?.photo ? `<img src="${esc(state.user.photo)}" alt="" referrerpolicy="no-referrer">` : ''}
        <span>${esc(state.profile?.name || state.user?.name || '')}</span>
        <button type="button" class="icon-btn" id="narrow" title="좁은 창으로 띄우기" aria-label="좁은 창으로 띄우기">${ICON.narrow}</button>
      </div>
    </div></header>
    <main id="view"></main>
    <div id="formsHost" hidden></div>`;
  $('#narrow').onclick = () => {
    const w = window.open(location.href.split('#')[0] + '#today', 'diary_narrow', 'width=420,height=900');
    if (!w) toast('팝업이 막혔어요. 브라우저 주소창의 팝업 허용을 눌러 주세요.');
  };
}

function badge() {
  const b = document.getElementById('roomBadge'); if (!b) return;
  const n = uncheckedMine(today()).length + (isOwner() ? (state.room?.requests || []).filter(r => r.status === 'open').length : 0);
  b.hidden = !n; b.textContent = n;
}

function route() {
  const jm = location.hash.match(/^#join=([A-Za-z0-9]+)/);
  if (jm) { history.replaceState(null, '', location.pathname + '#room'); roomReady.then(() => roomView.openJoin(jm[1])); }
  const key = (location.hash.slice(1) || 'today').split('?')[0];
  const R = ROUTES[key] || dashboard;
  document.querySelectorAll('[data-nav]').forEach(a => {
    if (a.dataset.nav === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  // 이전 화면의 입력칸에 커서가 남아 있으면 새 화면이 "적는 중"으로 보고 그리지 않으니 먼저 빼요
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (cleanup) { try { cleanup(); } catch (e) {} }
  cleanup = null;
  const view = $('#view'), host = $('#formsHost');
  if (key === 'forms') { view.hidden = true; host.hidden = false; view.innerHTML = ''; showForms(host); window.scrollTo(0, 0); return; }
  host.hidden = true; view.hidden = false;
  cleanup = R.render(view) || null;
  window.scrollTo(0, 0);
}

// 서류출력실: 메뉴 아래에 그대로 띄워요. 한 번 연 뒤에는 다른 탭에 다녀와도 적던 내용이 남아 있어요(창을 닫으면 사라짐).
// 학급일지에서 넘어올 때는 #forms?t=양식&pf=값 으로 와요(값은 서버로 가지 않아요).
function showForms(host) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const t = q.get('t'), pf = q.get('pf');
  let fr = host.querySelector('iframe');
  if (!fr || t || pf) {
    const src = `forms.html?embed=1${t ? '&t=' + encodeURIComponent(t) : ''}${pf ? '#pf=' + pf : ''}`;
    if (!fr) { fr = document.createElement('iframe'); fr.title = '서류출력실'; host.appendChild(fr); }
    fr.src = src;
  }
  if (t || pf) history.replaceState(null, '', location.pathname + '#forms');
  fitForms();
}
function fitForms() {
  const host = document.getElementById('formsHost'), fr = host?.querySelector('iframe');
  if (!fr || host.hidden) return;
  fr.style.height = Math.max(400, innerHeight - host.getBoundingClientRect().top) + 'px';
}
addEventListener('resize', fitForms);

// web.app 주소로 들어오면 로그인 주소와 같은 firebaseapp.com 주소로 옮겨요(휴대폰 로그인 때문)
(() => {
  const ad = firebaseConfig.authDomain || '';
  if (/\.firebaseapp\.com$/.test(ad) && location.hostname === ad.replace(/\.firebaseapp\.com$/, '.web.app')) location.replace(location.href.replace(location.hostname, ad));
})();

const LOGIN_ERR = {
  'auth/unauthorized-domain': '이 주소가 Firebase 승인 도메인에 없어요. Firebase 콘솔 → Authentication → 설정 → 승인된 도메인에 지금 주소를 추가해 주세요.',
  'auth/popup-blocked': '휴대폰이 로그인 창을 막았어요. 주소창 오른쪽 메뉴(⋮) → 설정 → 사이트 설정 → 팝업에서 이 사이트를 허용한 뒤 다시 눌러 주세요.',
  'auth/popup-closed-by-user': `로그인 창이 닫혔어요. 다시 눌러 주세요. 휴대폰에서는 https://${firebaseConfig.authDomain || '프로젝트.firebaseapp.com'} 주소로 열면 더 잘 돼요.`,
  'auth/cancelled-popup-request': '로그인 창이 닫혔어요. 다시 눌러 주세요.',
  'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
  'auth/web-storage-unsupported': '이 브라우저는 로그인 정보를 저장할 수 없어요. Chrome으로 열어 주세요.',
};
function openInChrome() {
  const u = location.href;
  if (/KAKAOTALK/i.test(navigator.userAgent)) { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(u); return; }
  if (/Android/i.test(navigator.userAgent)) { location.href = `intent://${u.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`; return; }
  navigator.clipboard?.writeText(u).then(() => alert('주소를 복사했어요. Safari나 Chrome에 붙여 넣어 열어 주세요.')).catch(() => alert(u));
}
function loginScreen(err) {
  if (!err && state.loginError) { err = LOGIN_ERR[state.loginError] || `로그인하지 못했어요 (${state.loginError}). 다시 시도해 주세요.`; state.loginError = null; }
  let waiting = false;
  try { waiting = !err && sessionStorage.getItem('loginRedirect') === '1'; sessionStorage.removeItem('loginRedirect'); } catch (e) {}
  const inApp = inAppBrowser();
  document.body.innerHTML = `
    <div class="login"><div class="card">
      <div class="logo" style="font-size:34px">우리반 다이어리</div>
      <p class="note" style="font-size:15px">학교에서 하루 종일 띄워 두는 선생님 다이어리예요.<br>구글 계정으로 로그인하면 어느 기기에서나 이어서 쓸 수 있어요.</p>
      ${inApp ? `<div class="card" style="border-color:#b45309;background:#fffbeb;padding:12px">
        <b>${esc(inApp)} 안에서 열려 있어요.</b>
        <p class="note" style="margin:6px 0">구글은 앱 안의 브라우저에서 로그인을 막아요. Chrome으로 열어 주세요.</p>
        <button type="button" class="btn main" id="gChrome">Chrome으로 열기</button></div>` : ''}
      <button type="button" class="gbtn" id="gIn">${ICON.google} 구글 계정으로 로그인</button>
      ${err ? `<p class="note" style="color:#b91c1c">${esc(err)}</p>` : ''}
      ${waiting ? '<p class="note" style="color:#6d28d9">구글에서 돌아왔는데 로그인이 끝나지 않았어요. 한 번 더 눌러 주세요.</p>' : ''}
      <p class="note">이름과 이메일만 확인해요. 학생 개인정보는 이 앱 서버에 저장하지 않아요.</p>
    </div></div>`;
  preloadAuth();
  if ($('#gChrome')) $('#gChrome').onclick = openInChrome;
  $('#gIn').onclick = async () => {
    try { await signIn(); }
    catch (e) {
      console.error(e);
      loginScreen(LOGIN_ERR[e?.code] || `로그인하지 못했어요 (${e?.code || '알 수 없는 오류'}). 다시 시도해 주세요.`);
    }
  };
}

let started = false;
let roomReady = Promise.resolve();
watchAuth(user => {
  if (!user) { started = false; loginScreen(); return; }
  if (started) return;
  started = true;
  roomReady = startRoom().catch(e => console.error(e));
  shell(); route();
  subscribe(badge);
  startFormsBridge();
  roomReady.then(badge);
}).catch(e => { console.error(e); document.body.innerHTML = '<p style="padding:20px">앱을 시작하지 못했어요. 새로고침해 주세요.</p>'; });

window.addEventListener('hashchange', () => { if (started) route(); });
