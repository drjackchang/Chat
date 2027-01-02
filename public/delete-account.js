'use strict';
// 刪除帳號網頁：不用安裝或登入 App 也能刪除（Google Play 要求）
let en = !/^zh/i.test(navigator.language || '') && !(navigator.languages || []).some((l) => /^zh/i.test(l));
const msg = document.getElementById('msg'), form = document.getElementById('form'), langBtn = document.getElementById('lang');
function draw() {
  document.documentElement.lang = en ? 'en' : 'zh-Hant';
  for (const el of document.querySelectorAll('main > div[lang]')) el.hidden = (el.lang === 'en') !== en;
  for (const el of document.querySelectorAll('[data-zh]')) el.textContent = en ? el.dataset.en : el.dataset.zh;
  langBtn.textContent = en ? '中文' : 'English';
}
langBtn.addEventListener('click', () => { en = !en; draw(); });
draw();
const ERR = {
  '帳號或密碼錯誤': 'Wrong ID or password.',
  '你是唯一的管理員，請先在管理後台指派另一位管理員': 'You are the only admin. Make someone else an admin first.',
};
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = form.querySelector('button');
  btn.disabled = true; msg.textContent = '';
  try {
    const r = await fetch('/api/delete-account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: form.username.value, password: form.password.value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(en ? ERR[d.error] || (r.status === 429 ? 'Too many attempts. Try again later.' : 'Something went wrong. Please try again.') : d.error || '刪除失敗，請再試一次');
    form.replaceChildren(msg);
    msg.textContent = en ? 'Your account has been deleted.' : '帳號已刪除。';
  } catch (err) { msg.textContent = err instanceof TypeError ? (en ? 'Can’t connect. Please try again.' : '連不上伺服器，請再試一次') : err.message; btn.disabled = false; }
});
