// 시작점: 로그인 → 머리줄 → 화면 바꾸기(#today, #timetable, #settings)
import { $, esc, toast, ICON } from './ui.js';
import { state, watchAuth, signIn } from './store.js';
import * as dashboard from './views/dashboard.js';
import * as timetable from './views/timetable.js';
import * as settings from './views/settings.js';

const ROUTES = { today: dashboard, timetable, settings };
const NAV = [
  ['today', '오늘'], ['timetable', '시간표'], ['forms', '서류출력실'],
  ['soon', '학급일지', '2단계'], ['soon', '학년 방', '2단계'], ['soon', '예산', '3단계'], ['settings', '설정'],
];
let cleanup = null;

function shell() {
  document.body.innerHTML = `
    <header class="top"><div class="top-in">
      <a class="logo" href="#today">우리반 다이어리</a>
      <nav class="nav" aria-label="주 메뉴">
        ${NAV.map(([k, l, s]) => k === 'soon' ? `<span class="soon" title="${s}에서 만들어요">${l}<small>${s}</small></span>`
          : k === 'forms' ? `<a href="forms.html">${l}</a>` : `<a href="#${k}" data-nav="${k}">${l}</a>`).join('')}
      </nav>
      <div class="me">
        ${state.mode === 'local' ? '<span class="mode-badge" title="이 브라우저에만 저장돼요">체험 모드</span>' : ''}
        ${state.user?.photo ? `<img src="${esc(state.user.photo)}" alt="" referrerpolicy="no-referrer">` : ''}
        <span>${esc(state.profile?.name || state.user?.name || '')}</span>
        <button type="button" class="icon-btn" id="narrow" title="좁은 창으로 띄우기" aria-label="좁은 창으로 띄우기">${ICON.narrow}</button>
      </div>
    </div></header>
    <main id="view"></main>`;
  $('#narrow').onclick = () => {
    const w = window.open(location.href.split('#')[0] + '#today', 'diary_narrow', 'width=420,height=900');
    if (!w) toast('팝업이 막혔어요. 브라우저 주소창의 팝업 허용을 눌러 주세요.');
  };
}

function route() {
  const key = (location.hash.slice(1) || 'today').split('?')[0];
  const R = ROUTES[key] || dashboard;
  document.querySelectorAll('[data-nav]').forEach(a => {
    if (a.dataset.nav === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (cleanup) { try { cleanup(); } catch (e) {} }
  const view = $('#view');
  cleanup = R.render(view) || null;
  window.scrollTo(0, 0);
}

function loginScreen(err) {
  document.body.innerHTML = `
    <div class="login"><div class="card">
      <div class="logo" style="font-size:34px">우리반 다이어리</div>
      <p class="note" style="font-size:15px">학교에서 하루 종일 띄워 두는 선생님 다이어리예요.<br>구글 계정으로 로그인하면 어느 기기에서나 이어서 쓸 수 있어요.</p>
      <button type="button" class="gbtn" id="gIn">${ICON.google} 구글 계정으로 로그인</button>
      ${err ? `<p class="note" style="color:#b91c1c">${esc(err)}</p>` : ''}
      <p class="note">이름과 이메일만 확인해요. 학생 개인정보는 이 앱 서버에 저장하지 않아요.</p>
    </div></div>`;
  $('#gIn').onclick = async () => {
    try { await signIn(); }
    catch (e) { loginScreen(e?.code === 'auth/unauthorized-domain' ? '이 주소가 Firebase 승인 도메인에 없어요. README의 "승인된 도메인" 단계를 확인해 주세요.' : '로그인하지 못했어요. 다시 시도해 주세요.'); }
  };
}

let started = false;
watchAuth(user => {
  if (!user) { started = false; loginScreen(); return; }
  if (started) return;
  started = true;
  shell(); route();
}).catch(e => { console.error(e); document.body.innerHTML = '<p style="padding:20px">앱을 시작하지 못했어요. 새로고침해 주세요.</p>'; });

window.addEventListener('hashchange', () => { if (started) route(); });
