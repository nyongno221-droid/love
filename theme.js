/* 화면 꾸미기: 글꼴 / 글자 크기 / 내 .ktheme 불러오기 (이 기기에만 저장) */
(() => {
'use strict';
const clean = t => t.replace(/\/\*[\s\S]*?\*\//g, '');
const prop = (b, n) => { const m = (b || '').match(new RegExp('(?:^|[\\s;])' + n + '\\s*:\\s*([^;\\n]*)')); return m ? m[1].trim() : ''; };
const color = (b, n) => (prop(b, n).match(/#[0-9a-fA-F]{3,8}/) || [''])[0];
const imgp = (b, n) => { const m = prop(b, n).match(/'([^']+)'\s*(?:(\d+)px\s+(\d+)px)?/); return m ? { f: m[1], l: +m[2] || 0, t: +m[3] || 0 } : null; };
const nums = (b, n) => (prop(b, n).match(/\d+/g) || []).map(Number);

async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf); let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('테마 파일(zip)이 아니에요');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const out = {};
  for (let i = 0; i < n; i++) {
    const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true),
      xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (name.endsWith('/') || name.startsWith('__MACOSX') || name.includes('.DS_Store')) continue;
    const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true); let d = u.subarray(s, s + cs);
    if (m === 8) d = new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    out[name] = d;
  }
  return out;
}

async function parseTheme(buf) {
  const z = await unzip(buf), ck = Object.keys(z).find(k => /KakaoTalkTheme\.css$/i.test(k));
  if (!ck) throw new Error('KakaoTalkTheme.css가 없어요');
  const B = {}; for (const m of clean(new TextDecoder().decode(z[ck])).matchAll(/([A-Za-z][\w-]*)\s*\{([^}]*)\}/g)) B[m[1]] = m[2];
  const t = { name: prop(B.ManifestStyle, '-kakaotalk-theme-name').replace(/['"]/g, '') || '내 테마', files: {}, c: {}, i: {}, e: {} };
  const find = f => { const b = f.replace(/\.png$/, ''); for (const k of [b + '@3x.png', b + '@2x.png', b + '.png']) { const h = Object.keys(z).find(x => x === k || x.endsWith('/' + k)); if (h) return h; } };
  const use = async (key, im) => {
    if (!im) return; const k = find(im.f); if (!k) return; t.files[k] = z[k];
    let w = 0, h = 0; try { const bm = await createImageBitmap(new Blob([z[k]])); w = bm.width; h = bm.height; } catch (e) {}
    t.i[key] = { k, l: im.l, t: im.t, w, h, s: /@3x/.test(k) ? 3 : 2 };
  };
  const M = B['MainViewStyle-Primary'], IN = B['InputBarStyle-Chat'], S = B['MessageCellStyle-Send'], R = B['MessageCellStyle-Receive'], T = B['TabBarStyle-Main'];
  Object.assign(t.c, { bg: color(M, 'background-color'), text: color(M, '-ios-text-color'), chatbg: color(B['BackgroundStyle-ChatRoom'], 'background-color'),
    input: color(IN, 'background-color'), send: color(IN, '-ios-send-normal-background-color'), sendfg: color(IN, '-ios-send-normal-foreground-color'),
    meText: color(S, '-ios-text-color'), aiText: color(R, '-ios-text-color') });
  t.e.me = nums(S, '-ios-title-edgeinsets'); t.e.ai = nums(R, '-ios-title-edgeinsets');
  await use('main', imgp(M, '-ios-background-image')); await use('chat', imgp(B['BackgroundStyle-ChatRoom'], '-ios-background-image'));
  await use('pf', imgp(B.DefaultProfileStyle, '-ios-profile-images')); await use('tabbg', imgp(T, '-ios-background-image'));
  await use('me1', imgp(S, '-ios-background-image')); await use('me2', imgp(S, '-ios-group-background-image'));
  await use('ai1', imgp(R, '-ios-background-image')); await use('ai2', imgp(R, '-ios-group-background-image'));
  for (const [n, a] of [['chat', 'chats'], ['letter', 'friends'], ['settings', 'more']]) {
    await use('t_' + n, imgp(T, `-ios-${a}-normal-icon-image`)); await use('ts_' + n, imgp(T, `-ios-${a}-selected-icon-image`));
  }
  return t;
}

function themeCSS(t, u) {
  const c = t.c, i = t.i, d = (p, v) => v ? `${p}:${v};` : '', g = k => i[k] ? `url("${u[i[k].k]}")` : 'none';
  let s = `:root{${d('--bg', c.bg)}${d('--text', c.text)}${d('--gold', c.send)}${d('--bubble-me', c.send)}` +
    (c.bg && c.send ? `--bg2:color-mix(in srgb,${c.send} 28%,${c.bg});` : '') + (c.bg && c.text ? `--line:color-mix(in srgb,${c.text} 16%,${c.bg});` : '') + '}' +
    `#root,.overlay.full{background:${c.bg || 'transparent'} ${g('main')} center top/cover no-repeat}` +
    `#view-chat{background:${c.chatbg || c.bg || 'transparent'} ${g('chat')} center top/cover no-repeat}` +
    (i.pf ? `.avatar,.pf{background-image:${g('pf')}}` : '') +
    `.inputbar,.attach{background:${c.input || '#fff'}}#input{${d('background', c.bg)}${d('color', c.text)}}` +
    `.send,.btn.primary{${d('background', c.send)}color:${c.sendfg || '#fff'}}.send{border-color:transparent}` +
    `.plus,.who-name,.tabs button,.tabs button.on{${d('color', c.text)}}.typing i{${d('background', c.text)}}` +
    `.tabs{background:${c.bg || 'transparent'} ${g('tabbg')} center top/100% 100% no-repeat}`;
  for (const n of ['chat', 'letter', 'settings']) {
    if (i['t_' + n]) s += `.tabs button[data-tab="${n}"] span{background-image:${g('t_' + n)}}`;
    if (i['ts_' + n]) s += `.tabs button[data-tab="${n}"].on span{background-image:${g('ts_' + n)}}`;
  }
  const side = (sd, col, off) => {
    const a = i[sd + '2'] || i[sd + '1']; if (!a || !a.w) return;
    const sc = a.s, W = a.w / sc, H = a.h / sc, L = a.l, T = a.t, e = t.e[sd];
    const bw = `${T}px ${W - L - 1}px ${H - T - 1}px ${L}px`, sl = (k) => `${k.t * k.s} ${k.w - k.l * k.s - k.s} ${k.h - k.t * k.s - k.s} ${k.l * k.s}`;
    const bi = (k) => `url("${u[k.k]}") ${sl(k)} fill / ${bw} stretch`;
    const sel = `.row.${sd} .bubble`;
    s += `${sel}{background:none;border:0;border-radius:0;isolation:isolate;${d('color', col)}` + (e.length === 4 ? `padding:${e[0]}px ${e[3]}px ${e[2]}px ${e[1]}px;` : '') + '}' +
      `${sel}::before,${sel}.first::before{content:"";position:absolute;z-index:-1;pointer-events:none;width:auto;height:auto;${off}border-style:solid;border-radius:0;background:none;border-width:${bw};border-image:${bi(a)}}` +
      (i[sd + '1'] && i[sd + '1'].w ? `${sel}.first::before{border-width:${bw};border-image:${bi(i[sd + '1'])}}` : '') + `${sel}::after,${sel}.first::after{content:none}`;
  };
  side('me', c.meText || c.text, 'top:-6px;left:-5px;right:-3px;bottom:-8px;');
  side('ai', c.aiText || c.text, 'top:-7px;left:-5px;right:-4px;bottom:-8px;');
  return s;
}

if (typeof document === 'undefined') { module.exports = { unzip, parseTheme, themeCSS }; return; }

/* ---------- 이 기기에 저장 ---------- */
const $ = s => document.querySelector(s);
let P = { font: '', size: 16, theme: '' };
try { Object.assign(P, JSON.parse(localStorage.getItem('ap_prefs') || '{}')); } catch (e) {}
const savePrefs = () => { try { localStorage.setItem('ap_prefs', JSON.stringify(P)); } catch (e) {} };
const db = new Promise((ok, no) => { const r = indexedDB.open('ap', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (m, f) => { const d = await db; return new Promise((ok, no) => { const r = f(d.transaction('kv', m).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const kvGet = k => tx('readonly', s => s.get(k)), kvSet = (k, v) => tx('readwrite', s => s.put(v, k)),
  kvDel = k => tx('readwrite', s => s.delete(k)), kvKeys = () => tx('readonly', s => s.getAllKeys()).catch(() => []);

/* ---------- 적용 ---------- */
const BASE = '-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif';
const base = new CSSStyleSheet(), tsheet = new CSSStyleSheet(), fsheet = new CSSStyleSheet();
base.replaceSync('#ap input[type=range]{width:100%;accent-color:var(--gold)}#ap .small{margin:6px 0 0}');
document.adoptedStyleSheets = [...document.adoptedStyleSheets, base, tsheet, fsheet];
let urls = [];
async function applyTheme() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const t = P.theme && await kvGet('theme:' + P.theme).catch(() => null);
  if (!t) { tsheet.replaceSync(''); return; }
  const u = {}; for (const k in t.files) { u[k] = URL.createObjectURL(new Blob([t.files[k]], { type: 'image/png' })); urls.push(u[k]); }
  tsheet.replaceSync(themeCSS(t, u));
}
function applyFont() {
  const fam = P.font ? `body,button,input,textarea{font-family:"${P.font}",${BASE}}` : '';
  fsheet.replaceSync(fam + `.bubble,#input,.letter-body,.reply,.l-item span,.hit div{font-size:${P.size}px}`);
}
async function loadFonts() {
  for (const k of await kvKeys()) if (String(k).startsWith('font:')) {
    try { const ff = new FontFace(k.slice(5), await kvGet(k)); await ff.load(); document.fonts.add(ff); } catch (e) {}
  }
}

/* ---------- 설정 탭에 끼워 넣기 ---------- */
const PRESETS = [['', '기본'], ['Apple SD Gothic Neo', '고딕 (산돌고딕)'], ['AppleMyungjo', '명조']];
const opt = (v, l, sel) => `<option value="${v}"${sel ? ' selected' : ''}>${l}</option>`;
const UI = `<div class="sec" id="ap"><h3>화면 꾸미기 · 이 기기에만 저장돼요</h3><div class="card">
<div class="field"><label>글꼴</label><select id="ap-font"></select>
<div class="row-btns"><button class="btn" id="ap-fadd">글꼴 파일 추가</button><button class="btn danger" id="ap-fdel">이 글꼴 지우기</button></div>
<input id="ap-ff" type="file" accept=".ttf,.otf,.woff,.woff2" hidden></div>
<div class="field"><label>글자 크기 <span id="ap-sv"></span></label><input id="ap-size" type="range" min="13" max="24" step="1"></div>
<div class="field"><label>테마</label><select id="ap-theme"></select>
<div class="row-btns"><button class="btn" id="ap-tadd">테마 파일(.ktheme) 추가</button><button class="btn danger" id="ap-tdel">이 테마 지우기</button></div>
<input id="ap-tf" type="file" hidden></div><p class="small muted" id="ap-msg"></p></div></div>`;

async function fill() {
  const keys = (await kvKeys()).map(String);
  const fonts = keys.filter(k => k.startsWith('font:')).map(k => k.slice(5)), themes = keys.filter(k => k.startsWith('theme:')).map(k => k.slice(6));
  $('#ap-font').innerHTML = PRESETS.map(([v, l]) => opt(v, l, P.font === v)).join('') + fonts.map(f => opt(f, f, P.font === f)).join('');
  $('#ap-theme').innerHTML = opt('', '기본 (폼폼푸린, 내장)', !P.theme) + themes.map(n => opt(n, n, P.theme === n)).join('');
  $('#ap-size').value = P.size; $('#ap-sv').textContent = P.size + 'px';
}
const msg = t => { const m = $('#ap-msg'); if (m) m.textContent = t; };

function wire(sec) {
  sec.addEventListener('click', async e => {
    const id = e.target.id;
    try {
      if (id === 'ap-fadd') $('#ap-ff').click();
      else if (id === 'ap-tadd') $('#ap-tf').click();
      else if (id === 'ap-fdel' && P.font && !PRESETS.some(p => p[0] === P.font)) { await kvDel('font:' + P.font); P.font = ''; savePrefs(); applyFont(); await fill(); msg('글꼴을 지웠어요. (다시 열면 완전히 반영돼요)'); }
      else if (id === 'ap-tdel' && P.theme) { await kvDel('theme:' + P.theme); P.theme = ''; savePrefs(); await applyTheme(); await fill(); msg('테마를 지웠어요'); }
    } catch (er) { msg('안 됐어요: ' + er.message); }
  });
  sec.addEventListener('input', e => {
    if (e.target.id !== 'ap-size') return;
    P.size = +e.target.value; $('#ap-sv').textContent = P.size + 'px'; savePrefs(); applyFont();
  });
  sec.addEventListener('change', async e => {
    const id = e.target.id, f = e.target.files && e.target.files[0];
    try {
      if (id === 'ap-font') { P.font = e.target.value; savePrefs(); applyFont(); }
      else if (id === 'ap-theme') { P.theme = e.target.value; savePrefs(); await applyTheme(); }
      else if (id === 'ap-ff' && f) {
        const name = f.name.replace(/\.[^.]+$/, ''), buf = await f.arrayBuffer(), ff = new FontFace(name, buf.slice(0));
        await ff.load(); document.fonts.add(ff); await kvSet('font:' + name, buf); P.font = name; savePrefs(); applyFont(); await fill(); msg(`'${name}' 글꼴을 적용했어요`);
      } else if (id === 'ap-tf' && f) {
        msg('테마를 읽는 중…'); const t = await parseTheme(await f.arrayBuffer());
        await kvSet('theme:' + t.name, t); P.theme = t.name; savePrefs(); await applyTheme(); await fill(); msg(`'${t.name}' 테마를 적용했어요`);
      }
    } catch (er) { msg('안 됐어요: ' + er.message); }
    if (f) e.target.value = '';
  });
}

const host = $('#settings');
function mount() {
  if (!host || host.querySelector('#ap')) return;
  const d = document.createElement('div'); d.innerHTML = UI; const sec = d.firstChild;
  host.insertBefore(sec, host.firstChild); wire(sec); fill();
}
if (host) { new MutationObserver(mount).observe(host, { childList: true }); mount(); }
(async () => { await loadFonts(); applyFont(); await applyTheme(); })();
})();
