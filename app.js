/* ==========================================================================
   app.js — 화면 동작 (core.js 위에서 돈다)
   - 대화·설정·사진은 core.js 가 암호화해서 GitHub 저장소에 저장
   - 콘솔에 대화 내용·토큰·열쇠를 찍지 않는다
   ========================================================================== */
(function () {
    'use strict';

    // ------------------------------------------------------------ 작은 도구
    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const CHAT = 'data/chat.json', CONF = 'data/config.json';
    const EMPTY = () => ({ chat: [], letters: {}, memory: { summary: '', upto: '' } });
    const clone = o => JSON.parse(JSON.stringify(o));
    const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

    function stamp(d = new Date()) {   // 2026-11-28T20:00:05+09:00  (ai.py 와 같은 모양)
        const p = n => String(Math.abs(n)).padStart(2, '0'), o = -d.getTimezoneOffset();
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
            + `${o >= 0 ? '+' : '-'}${p(Math.trunc(o / 60))}:${p(o % 60)}`;
    }
    const uid = pre => pre + Date.now().toString(16) + Math.random().toString(16).slice(2, 6);

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function linkify(escaped) {       // 이미 이스케이프된 글에서 http(s) 주소만 링크로
        return escaped.replace(/https?:\/\/[^\s<]+/g, u => {
            const clean = u.replace(/[.,!?)\]]+$/, ''), tail = u.slice(clean.length);
            return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${tail}`;
        });
    }
    const OOC_RE = /\*\s*OOC\s*[:：][\s\S]*?\*/gi;
    const stripOOC = t => String(t || '').replace(OOC_RE, '').trim();
    const isOOCOnly = m => !m.img && !!m.text && !stripOOC(m.text);
    const PHOTO_RE = /^\(\s*사진\s*[:：]\s*([\s\S]*?)\)$/;

    const parseDay = ds => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d); };
    const dayLabel = ds => { const d = parseDay(ds); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`; };
    function timeLabel(at) {
        const d = new Date(at); if (isNaN(d)) return '';
        const h = d.getHours();
        return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    function letterDay() {            // 새벽 5시 전이면 아직 어제 (ai.py letter_day 와 같음)
        const t = new Date(Date.now() - 5 * 3600 * 1000), p = n => String(n).padStart(2, '0');
        return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    }
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // ------------------------------------------------------------ 상태
    const S = {
        cfg: {}, chat: EMPTY(), photoURL: '',
        shown: 200, running: false, again: false, failed: false, timer: null,
        inflight: new Set(), attach: null, entered: false, tab: 'chat',
        letterBusy: false, replyBusy: false, memBusy: false, noclick: 0,
        draft: null, base: null, draftPhotoURL: ''
    };

    const DEF = {
        ai_name: 'AI', user_name: '나', ai_photo: '', timezone: 'Asia/Seoul',
        prompt: { character: '', user: '', examples: '', rules: '', chat: '', letter: '', reply: '', photo: '' },
        models: { main: [], light: [] }, think: { chat: 'high', letter: 'high' },
        temperature: 0.95, max_bubbles: 4, one_sentence: false,
        max_chat_replies_per_day: 60, max_letter_replies: 5,
        memory_every: 40, memory_chars: 600, history: 30, history_days: 3
    };
    const LEAVES = ['ai_name', 'user_name', 'ai_photo', 'timezone',
        'prompt.character', 'prompt.user', 'prompt.examples', 'prompt.rules', 'prompt.chat', 'prompt.letter', 'prompt.reply', 'prompt.photo',
        'models.main', 'models.light', 'think.chat', 'think.letter', 'temperature', 'max_bubbles', 'one_sentence',
        'max_chat_replies_per_day', 'max_letter_replies', 'memory_every', 'memory_chars', 'history', 'history_days'];
    const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
    function setPath(o, p, v) {
        const ks = p.split('.'); let a = o;
        ks.slice(0, -1).forEach(k => { if (a[k] == null || typeof a[k] !== 'object') a[k] = {}; a = a[k]; });
        a[ks[ks.length - 1]] = v;
    }
    function merged(cfg) {
        const out = clone(DEF);
        LEAVES.forEach(p => { const v = getPath(cfg || {}, p); if (v !== undefined && v !== null && v !== '') setPath(out, p, clone(v)); });
        return out;
    }
    const cfgNum = (k) => { const v = Number(S.cfg[k]); return Number.isFinite(v) && S.cfg[k] !== '' && S.cfg[k] != null ? v : DEF[k]; };
    const aiName = () => S.cfg.ai_name || '표유리';

    function norm(d) {
        d = d || {};
        if (!Array.isArray(d.chat)) d.chat = [];
        if (!d.letters || typeof d.letters !== 'object') d.letters = {};
        if (!d.memory || typeof d.memory !== 'object') d.memory = { summary: '', upto: '' };
        if (!Array.isArray(d.memory_log)) d.memory_log = [];
        return d;
    }
    const saveChat = (fn, msg) => Core.modifyJSON(CHAT, EMPTY(), d => { norm(d); fn(d); return d; }, msg);

    // ------------------------------------------------------------ 토스트 · 겹침 창
    const ov = $('#overlay'), viewer = $('#viewer'), toastEl = $('#toast');
    let toastT = null;
    function toast(msg, ms) {
        toastEl.textContent = msg; toastEl.hidden = false;
        clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, ms || 2200);
    }
    function openOverlay(html, full) {
        ov.className = 'overlay' + (full ? ' full' : '');
        ov.innerHTML = html; ov.hidden = false;
        ov.onclick = full ? null : (e => { if (e.target === ov) closeOverlay(); });
        return ov;
    }
    function closeOverlay() { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; }
    function actionSheet(title, actions) {
        openOverlay(`<div class="sheet">${title ? `<h4>${esc(title)}</h4>` : ''}`
            + actions.map((a, i) => `<button class="act ${a.danger ? 'danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')
            + `<button class="act" data-i="x">취소</button></div>`);
        ov.onclick = e => {
            const b = e.target.closest('[data-i]');
            if (b) { const i = b.dataset.i; closeOverlay(); if (i !== 'x') actions[i].fn(); }
            else if (e.target === ov) closeOverlay();
        };
    }
    function confirmBox(msg, label, danger) {
        return new Promise(res => {
            openOverlay(`<div class="sheet"><p>${esc(msg)}</p><div class="btns"><button class="btn" data-r="0">취소</button>`
                + `<button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(label || '확인')}</button></div></div>`);
            ov.onclick = e => {
                const b = e.target.closest('[data-r]');
                if (b) { closeOverlay(); res(b.dataset.r === '1'); }
                else if (e.target === ov) { closeOverlay(); res(false); }
            };
        });
    }
    function textBox(title, value, opts) {   // 글 고치는 창 → 글 / null
        opts = opts || {};
        return new Promise(res => {
            openOverlay(`<div class="sheet"><h4>${esc(title)}</h4>${opts.note ? `<p class="muted small">${esc(opts.note)}</p>` : ''}`
                + (opts.single ? `<input id="tb" class="tbin" type="${opts.password ? 'password' : 'text'}" autocomplete="off" autocapitalize="off" spellcheck="false">` : `<textarea id="tb"></textarea>`)
                + `<div class="btns"><button class="btn" data-r="0">취소</button><button class="btn primary" data-r="1">저장</button></div></div>`);
            const t = $('#tb'); t.value = value || '';
            ov.onclick = e => {
                const b = e.target.closest('[data-r]');
                if (b) { const v = t.value; closeOverlay(); res(b.dataset.r === '1' ? v : null); }
                else if (e.target === ov) { closeOverlay(); res(null); }
            };
        });
    }
    function copyText(t) {
        const done = () => toast('복사했어요');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => legacyCopy(t, done));
        else legacyCopy(t, done);
    }
    function legacyCopy(t, done) {
        const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', '');
        a.className = 'offscreen'; document.body.appendChild(a); a.select();
        try { document.execCommand('copy'); done(); } catch (e) { toast('복사하지 못했어요'); }
        a.remove();
    }

    // 꾹 누르기 (500ms, PC는 오른쪽 클릭)
    function pressable(el, sel, onPress) {
        let st = null;
        const clear = () => { if (st) clearTimeout(st.t); st = null; };
        el.addEventListener('pointerdown', e => {
            if (e.button > 0 || e.target.closest('a')) return;
            const t = e.target.closest(sel); if (!t) return;
            clear();
            st = { x: e.clientX, y: e.clientY, t: setTimeout(() => { S.noclick = Date.now(); st = null; onPress(t); }, 500) };
        });
        el.addEventListener('pointermove', e => { if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) clear(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, clear));
        el.addEventListener('scroll', clear, { passive: true });
        el.addEventListener('contextmenu', e => {
            const t = e.target.closest(sel); if (!t) return;
            e.preventDefault();
            if (Date.now() - S.noclick > 700) { S.noclick = Date.now(); onPress(t); }
        });
    }
    const justPressed = () => Date.now() - S.noclick < 700;

    // ------------------------------------------------------------ 오류 안내
    function fail(e) {
        if (!e) return;
        if (e.code === 'notoken' || e.code === 'nokey') { toast(e.message); showWizard(); return; }
        if (e.code === 'badkey') { toast('열쇠가 맞지 않아요. 설정 → 이 기기에서 확인해 주세요', 3500); if (S.entered) setTab('settings'); return; }
        if (e.status === 401 || e.status === 403 || e.status === 404) { toast('토큰 권한(Contents·Actions 읽기/쓰기)을 확인해 주세요', 3500); return; }
        toast(e.message || '문제가 생겼어요', 3000);
    }

    // ------------------------------------------------------------ 프로필 사진
    async function loadPhoto() {
        S.photoURL = '';
        if (S.cfg.ai_photo) { try { S.photoURL = await Core.imageURL(S.cfg.ai_photo); } catch (e) { /* 없는 사진 */ } }
        paintHeader(); if (S.tab === 'chat') renderChat();
    }
    const initial = () => Array.from(aiName())[0] || 'A';
    function avatarInner(url) { return url ? `<img src="${esc(url)}" alt="">` : esc(initial()); }
    function paintHeader() {
        $('#ai-name').textContent = aiName();
        $('#avatar').innerHTML = avatarInner(S.photoURL);
    }

    // ------------------------------------------------------------ 설치 마법사
    function showWizard() {
        $('#app').hidden = true; $('#wizard').hidden = false; closeOverlay();
        const hasToken = !!Core.token();
        $('#wiz-step1').hidden = hasToken; $('#wiz-step2').hidden = !hasToken;
        $('#wiz-msg').textContent = '';
        if (hasToken) wizStep2();
    }
    async function wizStep2() {
        $('#wiz-new').hidden = true; $('#wiz-paste').hidden = true;
        try {
            const res = await Core.api('/contents/' + CONF, { raw: true });
            if (res.status === 404) { $('#wiz-new').hidden = false; }
            else if (res.ok) { $('#wiz-paste').hidden = false; }
            else throw Object.assign(new Error('GitHub ' + res.status), { status: res.status });
        } catch (e) {
            if (e.status === 401 || e.status === 403) { Core.token(''); $('#wiz-step1').hidden = false; $('#wiz-step2').hidden = true; }
            $('#wiz-msg').textContent = '저장소에 연결하지 못했어요. 토큰 권한과 저장소 이름을 확인해 주세요.';
        }
    }
    $('#wiz-token-ok').onclick = async () => {
        const v = $('#wiz-token').value.trim(); const msg = $('#wiz-msg');
        if (!v) { msg.textContent = '토큰을 붙여 넣어 주세요.'; return; }
        Core.token(v); msg.textContent = '확인하는 중…';
        try {
            await Core.api('');
            $('#wiz-token').value = ''; msg.textContent = '';
            $('#wiz-step1').hidden = true; $('#wiz-step2').hidden = false; wizStep2();
        } catch (e) {
            Core.token('');
            msg.textContent = e.status === 404 ? '저장소를 못 찾았어요. 주소(아이디.github.io/저장소)와 토큰의 저장소 선택을 확인해 주세요.'
                : e.status === 401 ? '토큰이 맞지 않아요.' : '연결하지 못했어요: ' + (e.message || '');
        }
    };
    $('#wiz-newkey').onclick = () => {
        const k = Core.newKey(); Core.keyText(k);        // 바로 이 기기에 저장 (화면을 닫아도 설정에서 다시 볼 수 있음)
        $('#wiz-keytext').textContent = k; $('#wiz-keybox').hidden = false; $('#wiz-newkey').hidden = true;
    };
    $('#wiz-copy').onclick = () => copyText($('#wiz-keytext').textContent);
    $('#wiz-keydone').onclick = () => enterApp('settings');
    $('#wiz-keyok').onclick = async () => {
        const v = $('#wiz-keyin').value.replace(/\s+/g, ''), msg = $('#wiz-msg');
        if (!v) return;
        const old = Core.keyText(); Core.keyText(v); msg.textContent = '확인하는 중…';
        try { await Core.readJSON(CONF, {}); $('#wiz-keyin').value = ''; msg.textContent = ''; enterApp('chat'); }
        catch (e) { Core.keyText(old); msg.textContent = e.code === 'badkey' ? '열쇠가 맞지 않아요. 처음 만든 열쇠를 그대로 붙여 넣어 주세요.' : '확인하지 못했어요: ' + (e.message || ''); }
    };

    // ------------------------------------------------------------ 시작
    async function boot() {
        if (!Core.token() || !Core.keyText()) { showWizard(); return; }
        enterApp('chat');
    }
    async function enterApp(tab) {
        $('#wizard').hidden = true; $('#app').hidden = false; S.entered = true;
        setTab(tab || 'chat'); paintHeader();
        try { await loadAll(); }
        catch (e) { fail(e); }
        paintHeader(); renderChat({ bottom: true }); renderLetters();
        if (S.tab === 'settings') renderSettings();
        loadPhoto();
    }
    async function loadAll() {
        const [c, f] = await Promise.all([Core.readJSON(CHAT, EMPTY()), Core.readJSON(CONF, {})]);
        S.chat = norm(c.data); S.cfg = f.data || {};
    }
    async function load(manual) {
        if (S.running || S.inflight.size || !S.entered) return;
        try {
            const c = await Core.readJSON(CHAT, EMPTY());
            if (S.running || S.inflight.size) return;
            S.chat = norm(c.data);
            renderChat(); if (S.tab === 'letter') renderLetters();
            if (manual) toast('새로 불러왔어요');
        } catch (e) { if (manual) fail(e); }
    }

    // ------------------------------------------------------------ 탭
    function setTab(t) {
        S.tab = t;
        ['chat', 'letter', 'settings'].forEach(n => { $('#view-' + n).hidden = n !== t; });
        $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
        if (t === 'chat') renderChat({ bottom: true });
        if (t === 'letter') renderLetters();
        if (t === 'settings') renderSettings();
    }
    $$('.tabs button').forEach(b => { b.onclick = () => { closeOverlay(); setTab(b.dataset.tab); }; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

    // ------------------------------------------------------------ 채팅 그리기
    const msgs = $('#msgs');
    const nearBottom = () => msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120;

    function bubblesHTML(list, o) {
        o = o || {};
        const lastMe = (() => { for (let i = list.length - 1; i >= 0; i--) { if (list[i].from === 'ai') return null; if (list[i].from === 'me') return list[i].id; } return null; })();
        let html = '', prevDay = '';
        list.forEach((m, i) => {
            const prev = list[i - 1], next = list[i + 1];
            const day = String(m.at || '').slice(0, 10);
            if (day && day !== prevDay) { html += `<div class="day"><span>${esc(dayLabel(day))}</span></div>`; prevDay = day; }
            const me = m.from === 'me';
            const groupStart = !prev || prev.from !== m.from || String(prev.at || '').slice(0, 10) !== day;
            const minute = x => String(x.at || '').slice(0, 16);
            const showTime = !next || next.from !== m.from || minute(next) !== minute(m);
            const text = stripOOC(m.text);

            if (isOOCOnly(m)) {
                html += `<div class="row ooc-row" data-id="${esc(m.id)}"><span class="ooc" data-ooc="1">OOC</span></div>`;
                return;
            }
            const lines = [];
            if (m.img) {
                lines.push(`<span class="photo ${m.land ? 'land' : 'port'}" data-photo="1"><img data-p="${esc(m.img)}" alt="사진"></span>`);
            }
            const pm = !me && PHOTO_RE.exec(text);
            if (pm) {
                lines.push(`<span class="photo card land"><span class="cam">📷</span><span>${esc(pm[1].trim())}</span></span>`);
            } else if (text) {
                lines.push(`<div class="bubble${groupStart && !m.img ? ' first' : ''}">${linkify(esc(text))}</div>`);
            }
            if (!lines.length) return;
            const meta = (m.fav ? '<span class="fav-dot">♥</span>' : '') + (showTime ? `<span class="time">${esc(timeLabel(m.at))}</span>` : '');
            const retry = (me && !o.readonly && S.failed && !S.running && m.id === lastMe) ? '<button class="retry" data-retry="1" aria-label="다시 요청">↻</button>' : '';
            const body = lines.map((l, k) => `<div class="line">${l}${k === lines.length - 1 ? retry + meta : ''}</div>`).join('');
            html += `<div class="row ${me ? 'me' : 'ai'}${groupStart ? ' first' : ''}" data-id="${esc(m.id)}">`
                + (me ? '' : (groupStart ? `<div class="pf">${avatarInner(S.photoURL)}</div>` : '<div class="pf ghost"></div>'))
                + `<div class="col">${!me && groupStart ? `<div class="who-name">${esc(aiName())}</div>` : ''}${body}</div></div>`;
        });
        return html;
    }

    function renderChat(opts) {
        opts = opts || {};
        if (S.tab !== 'chat' && !opts.force) return;
        const list = S.chat.chat, start = Math.max(0, list.length - S.shown);
        const prevH = msgs.scrollHeight, prevTop = msgs.scrollTop, wasBottom = nearBottom();
        let html = bubblesHTML(list.slice(start));
        if (!list.length) html = `<div class="empty">${esc(aiName())}에게 첫 메시지를 보내 보세요.</div>`;
        if (S.running) html += `<div class="row ai first typing"><div class="pf">${avatarInner(S.photoURL)}</div><div class="col"><div class="line"><div class="bubble"><i></i><i></i><i></i></div></div></div></div>`;
        msgs.innerHTML = html;
        $$('img[data-p]', msgs).forEach(img => {
            Core.imageURL(img.dataset.p).then(u => { if (u) img.src = u; }).catch(() => {});
        });
        if (opts.bottom || wasBottom) msgs.scrollTop = msgs.scrollHeight;
        else msgs.scrollTop = prevTop + (opts.prepend ? msgs.scrollHeight - prevH : 0);
    }
    msgs.addEventListener('scroll', () => {
        if (msgs.scrollTop < 60 && S.shown < S.chat.chat.length) { S.shown += 100; renderChat({ prepend: true }); }
    }, { passive: true });

    msgs.addEventListener('click', e => {
        if (justPressed()) return;
        const rt = e.target.closest('[data-retry]');
        if (rt) { S.failed = false; renderChat(); triggerAI(); return; }
        const ph = e.target.closest('[data-photo]');
        if (ph) { const img = $('img', ph); if (img && img.src) showViewer(img.src); }
    });
    let lastTap = 0;
    msgs.addEventListener('click', e => {      // OOC 칩 두 번 누르기 → 원문 수정
        const chip = e.target.closest('[data-ooc]'); if (!chip) return;
        const now = Date.now(); if (now - lastTap < 400) editMsg(chip.closest('[data-id]').dataset.id); lastTap = now;
    });
    msgs.addEventListener('dblclick', e => { const chip = e.target.closest('[data-ooc]'); if (chip) { lastTap = 0; editMsg(chip.closest('[data-id]').dataset.id); } });
    function showViewer(src) {
        viewer.innerHTML = ''; const im = document.createElement('img'); im.src = src; im.alt = '';
        viewer.appendChild(im); viewer.hidden = false; viewer.onclick = () => { viewer.hidden = true; viewer.innerHTML = ''; };
    }

    // ------------------------------------------------------------ 말풍선 메뉴 (하트·수정·복사·삭제)
    pressable(msgs, '[data-id]', row => openMsgMenu(row.dataset.id));
    function openMsgMenu(id) {
        const m = S.chat.chat.find(x => x.id === id); if (!m) return;
        actionSheet('', [
            { label: m.fav ? '♥ 하트 빼기' : '♡ 하트', fn: () => patchMsg(id, x => { if (!m.fav) x.fav = true; else delete x.fav; }, '하트') },
            { label: '수정', fn: () => editMsg(id) },
            { label: '복사', fn: () => copyText(stripOOC(m.text) || m.text || '') },
            { label: '삭제', danger: true, fn: () => deleteMsg(id) }
        ]);
    }
    async function patchMsg(id, fn, label) {
        // 하트를 켜는지 끄는지를 지금 정해서 서버에도 같은 값으로 적용
        const m = S.chat.chat.find(x => x.id === id); if (!m) return;
        const turnOn = !m.fav;
        const apply = (x) => { if (label === '하트') { if (turnOn) x.fav = true; else delete x.fav; } else fn(x); };
        apply(m); renderChat();
        try { await saveChat(d => { const x = d.chat.find(y => y.id === id); if (x) apply(x); }, label); }
        catch (e) { fail(e); load(); }
    }
    async function editMsg(id) {
        const m = S.chat.chat.find(x => x.id === id); if (!m) return;
        const v = await textBox('메시지 수정', m.text || '');
        if (v === null) return;
        patchMsg(id, x => { x.text = v; }, '수정');
    }
    async function deleteMsg(id) {
        if (!(await confirmBox('이 메시지를 지울까요?', '삭제', true))) return;
        S.chat.chat = S.chat.chat.filter(x => x.id !== id); renderChat();
        try { await saveChat(d => { d.chat = d.chat.filter(x => x.id !== id); }, '삭제'); }
        catch (e) { fail(e); load(); }
    }

    // ------------------------------------------------------------ 보내기
    const input = $('#input'), sendBtn = $('#b-send');
    function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 130) + 'px'; }
    function syncSend() { sendBtn.disabled = !input.value.trim() && !S.attach; }
    input.addEventListener('input', () => { autosize(); syncSend(); });
    const isDesktop = matchMedia('(hover: hover) and (pointer: fine)').matches;
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && isDesktop && !e.isComposing) { e.preventDefault(); send(); }
    });
    sendBtn.onclick = send;
    $('#b-plus').onclick = () => $('#file').click();
    $('#file').onchange = e => {
        const f = e.target.files && e.target.files[0]; e.target.value = '';
        if (!f) return;
        S.attach = f; $('#attach-img').src = URL.createObjectURL(f); $('#attach').hidden = false; syncSend();
    };
    function clearAttach() { S.attach = null; $('#attach').hidden = true; $('#attach-img').removeAttribute('src'); syncSend(); }
    $('#attach-x').onclick = clearAttach;
    syncSend();

    async function send() {
        const text = input.value.trim(), file = S.attach;
        if (!text && !file) return;
        input.value = ''; autosize();
        const m = { id: uid('m'), from: 'me', text, at: stamp() };
        if (file) {
            clearAttach(); sendBtn.disabled = true; toast('사진을 올리는 중…', 8000);
            try { const up = await Core.uploadImage(file, 'chat'); m.img = up.path; m.land = up.land; m.at = stamp(); toastEl.hidden = true; }
            catch (e) { fail(e); input.value = text; autosize(); syncSend(); return; }
        }
        S.chat.chat.push(m); S.failed = false; renderChat({ bottom: true });
        const p = saveChat(d => { if (!d.chat.some(x => x.id === m.id)) d.chat.push(m); }, '메시지');
        S.inflight.add(p);
        p.then(() => {
            if (!S.chat.chat.some(x => x.id === m.id)) { S.chat.chat.push(m); renderChat(); }
        }).catch(e => {
            S.chat.chat = S.chat.chat.filter(x => x.id !== m.id);
            if (!input.value) { input.value = text; autosize(); }
            renderChat(); fail(e);
        }).finally(() => { S.inflight.delete(p); syncSend(); });
        syncSend();
        if (isOOCOnly(m)) { toast('다음 답부터 반영돼요'); return; }
        clearTimeout(S.timer); S.timer = setTimeout(fire, 4000);   // 마지막으로 보낸 뒤 4초
    }
    async function fire() {
        while (S.inflight.size) await Promise.allSettled(Array.from(S.inflight));
        triggerAI();
    }
    async function triggerAI() {
        if (S.running) { S.again = true; return; }
        S.running = true; S.failed = false; renderChat({ bottom: true });
        const old = S.chat.updated_at;
        let res = 'failure';
        try { res = await Core.runAI('chat'); } catch (e) { fail(e); res = 'error'; }
        if (res === 'success') {
            try { S.chat = norm(await Core.reloadUntilChanged(CHAT, EMPTY(), old)); } catch (e) { fail(e); }
        } else if (res !== 'error') {
            S.failed = true; toast('답장을 못 받았어요. GitHub → Actions → ai 기록을 확인해 주세요', 4000);
        } else S.failed = true;
        S.running = false; renderChat({ bottom: true });
        if (S.again) { S.again = false; triggerAI(); }
    }

    // ------------------------------------------------------------ 위 막대: 검색 · 하트 · 새로 고침
    $('#b-refresh').onclick = () => load(true);
    $('#l-refresh').onclick = () => load(true);
    function goTo(id) {
        const list = S.chat.chat, idx = list.findIndex(x => x.id === id); if (idx < 0) return;
        const need = list.length - idx; if (need > S.shown) S.shown = need + 20;
        renderChat({ force: true });
        const el = msgs.querySelector(`[data-id="${CSS.escape(id)}"]`);
        if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 1800); }
    }
    function hitsHTML(rows, q) {
        if (!rows.length) return '<div class="empty">없어요.</div>';
        const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
        return rows.map(m => {
            let t = esc(stripOOC(m.text) || (m.img ? '(사진)' : ''));
            if (re) t = t.replace(re, x => `<mark>${x}</mark>`);
            return `<button class="hit" data-go="${esc(m.id)}"><small>${esc(dayLabel(String(m.at).slice(0, 10)))} ${esc(timeLabel(m.at))} · ${m.from === 'me' ? '나' : esc(aiName())}</small><div>${t}</div></button>`;
        }).join('');
    }
    function panel(title, headExtra, listHTML) {
        openOverlay(`<div class="panel"><header class="bar"><button class="icon" data-close="1" aria-label="닫기">←</button>${headExtra || `<div class="title">${esc(title)}</div>`}<span class="sp"></span></header><main class="scroll" id="pl">${listHTML}</main></div>`, true);
        ov.onclick = e => {
            if (e.target.closest('[data-close]')) { closeOverlay(); return; }
            const g = e.target.closest('[data-go]');
            if (g) { const id = g.dataset.go; closeOverlay(); goTo(id); }
        };
    }
    $('#b-search').onclick = () => {
        panel('', '<input id="q" type="search" placeholder="대화 검색" autocomplete="off">', '<div class="empty">찾을 글자를 입력하세요.</div>');
        const q = $('#q'); q.focus();
        q.oninput = () => {
            const v = q.value.trim().toLowerCase();
            if (!v) { $('#pl').innerHTML = '<div class="empty">찾을 글자를 입력하세요.</div>'; return; }
            const rows = S.chat.chat.filter(m => (stripOOC(m.text) || '').toLowerCase().includes(v)).slice(-100).reverse();
            $('#pl').innerHTML = hitsHTML(rows, q.value.trim());
        };
    };
    $('#b-fav').onclick = () => {
        const rows = S.chat.chat.filter(m => m.fav).reverse();
        panel('하트 모아 보기', '', hitsHTML(rows, ''));
    };

    // ------------------------------------------------------------ 편지
    const lettersEl = $('#l-list'), todayBtn = $('#l-today');
    function renderLetters() {
        const L = S.chat.letters || {}, keys = Object.keys(L).sort().reverse();
        const today = letterDay();
        todayBtn.hidden = !!L[today] && !S.letterBusy;
        todayBtn.disabled = S.letterBusy;
        todayBtn.textContent = S.letterBusy ? '편지 쓰는 중… (1~2분)' : '오늘 편지 받기';
        lettersEl.innerHTML = keys.length ? keys.map(d => {
            const l = L[d], pre = String(l.body || '').replace(/\s+/g, ' ').slice(0, 80);
            return `<button class="l-item" data-d="${esc(d)}"><b>${esc(dayLabel(d))}${(l.replies || []).length ? ` · 💬${l.replies.length}` : ''}</b><span>${esc(pre)}</span></button>`;
        }).join('') : '<div class="empty">아직 편지가 없어요.</div>';
    }
    todayBtn.onclick = () => getLetter(null, false);
    async function getLetter(day, force) {
        if (S.letterBusy) return;
        S.letterBusy = true; renderLetters();
        try {
            const old = S.chat.updated_at, inp = {};
            if (day) inp.date = day; if (force) inp.force = 'true';
            const r = await Core.runAI('letter', inp);
            if (r === 'success') { S.chat = norm(await Core.reloadUntilChanged(CHAT, EMPTY(), old)); toast('편지가 왔어요'); }
            else toast('편지를 못 받았어요. GitHub → Actions → ai 기록을 확인해 주세요', 4000);
        } catch (e) { fail(e); }
        S.letterBusy = false; renderLetters();
    }
    lettersEl.addEventListener('click', e => {
        if (justPressed()) return;
        const b = e.target.closest('[data-d]'); if (b) openLetter(b.dataset.d);
    });
    pressable(lettersEl, '[data-d]', b => {
        const d = b.dataset.d, l = (S.chat.letters || {})[d]; if (!l) return;
        actionSheet(dayLabel(d), [
            { label: '다시 쓰기', fn: async () => { if (await confirmBox('이 날 편지를 다시 쓸까요? 지금 편지는 새 편지로 바뀌어요.', '다시 쓰기')) getLetter(d, true); } },
            { label: '복사', fn: () => copyText(l.body || '') },
            { label: '삭제', danger: true, fn: async () => {
                if (!(await confirmBox('이 편지를 지울까요?', '삭제', true))) return;
                delete S.chat.letters[d]; renderLetters();
                try { await saveChat(x => { delete x.letters[d]; }, '편지 삭제'); } catch (er) { fail(er); load(); }
            } }
        ]);
    });

    function openLetter(day, keepScroll) {
        const l = (S.chat.letters || {})[day]; if (!l) return;
        const reps = l.replies || [], max = cfgNum('max_letter_replies');
        const aiCount = reps.filter(r => r.from === 'ai').length;
        const pending = reps.length && reps[reps.length - 1].from === 'me';
        const thread = reps.map(r => `<div class="reply ${r.from === 'ai' ? 'ai' : ''}"><small>${r.from === 'ai' ? esc(aiName()) : '나'} · ${esc(timeLabel(r.at))}</small>${linkify(esc(r.text))}</div>`).join('');
        let foot;
        if (S.replyBusy) foot = '<p class="muted small">답글 쓰는 중…</p>';
        else if (aiCount >= max) foot = '<p class="muted small">이 편지에는 답글을 더 달지 않아요.</p>';
        else foot = `${pending ? '<button class="btn" id="r-retry">답글 다시 요청</button>' : ''}<div class="field"><textarea id="r-text" rows="3" placeholder="답장 쓰기"></textarea></div><button class="btn primary" id="r-send">답장 보내기</button>`;
        openOverlay(`<div class="panel"><header class="bar"><button class="icon" data-close="1" aria-label="닫기">←</button><div class="title">${esc(dayLabel(day))}</div><span class="sp"></span></header>`
            + `<main class="scroll" id="lv"><div class="letter-body">${linkify(esc(l.body || ''))}</div><div class="thread">${thread}${foot}</div></main></div>`, true);
        const lv = $('#lv'); if (!keepScroll) lv.scrollTop = 0; else lv.scrollTop = lv.scrollHeight;
        ov.onclick = e => { if (e.target.closest('[data-close]')) { closeOverlay(); renderLetters(); } };
        const ta = $('#r-text'); if (ta) ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 200) + 'px'; });
        const rs = $('#r-send'); if (rs) rs.onclick = async () => {
            const v = ta.value.trim(); if (!v) return;
            const r = { id: uid('r'), from: 'me', text: v, at: stamp() };
            l.replies = (l.replies || []).concat([r]);
            try { await saveChat(d => { const x = d.letters[day]; if (x) { x.replies = x.replies || []; if (!x.replies.some(y => y.id === r.id)) x.replies.push(r); } }, '편지 답장'); }
            catch (e) { l.replies = l.replies.filter(y => y.id !== r.id); fail(e); return; }
            askReply(day);
        };
        const rr = $('#r-retry'); if (rr) rr.onclick = () => askReply(day);
    }
    async function askReply(day) {
        S.replyBusy = true; openLetter(day, true);
        try {
            const old = S.chat.updated_at, r = await Core.runAI('reply', { date: day });
            if (r === 'success') S.chat = norm(await Core.reloadUntilChanged(CHAT, EMPTY(), old));
            else toast('답글을 못 받았어요. GitHub → Actions → ai 기록을 확인해 주세요', 4000);
        } catch (e) { fail(e); }
        S.replyBusy = false;
        if (!ov.hidden && $('#lv')) openLetter(day, true);
    }

    // ------------------------------------------------------------ 설정
    const settingsEl = $('#settings'), savebar = $('#savebar');
    const PROMPTS = [
        ['character', '캐릭터 프롬프트', '성격·관계·말투·배경 등 전부 붙여 넣으세요. 길어도 괜찮아요.', '', 10],
        ['user', '나에 대해 (선택)', '캐릭터가 알아야 할 내 정보', '', 3],
        ['examples', '말투 예시 (선택)', '이런 식으로 말해요, 하는 예시들', '', 4],
        ['rules', '절대 규칙 (선택)', '절대 하면 안 되는 것', '', 3],
        ['chat', '메시지 쓰는 법', '메시지 답장을 어떻게 쓸지', '비우면: 짧은 말풍선 1~3개. 메신저처럼 자연스럽게.', 3],
        ['letter', '편지 쓰는 법', '편지를 어떻게 쓸지', '비우면: 손편지. 500~900자. 오늘 나눈 이야기를 떠올리며.', 3],
        ['reply', '답글 쓰는 법', '내 답장에 다는 답글', '비우면: 짧은 추신. 2~5문장.', 3],
        ['photo', '사진 규칙', '캐릭터가 (사진: 설명) 카드를 보내는 규칙', "비우면 기본 규칙. 사진을 아예 안 보내게 하려면 '사진은 보내지 마.'라고 쓰세요.", 3]
    ];
    const THINK = [['off', '끄기'], ['low', '낮음'], ['medium', '보통'], ['high', '높음']];

    function fText(p, label, hint, ph) { return `<div class="field"><label>${esc(label)}</label>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<input type="text" data-k="${p}" data-t="text" placeholder="${esc(ph || '')}" autocomplete="off"></div>`; }
    function fArea(p, label, hint, ph, rows, t) { return `<div class="field"><label>${esc(label)}</label>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<textarea data-k="${p}" data-t="${t || 'text'}" rows="${rows || 3}" placeholder="${esc(ph || '')}"></textarea><div class="count" data-c="${p}"></div></div>`; }
    function fNum(p, label, hint, min, max, step) { return `<div class="field"><label>${esc(label)}</label>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<input type="number" inputmode="decimal" data-k="${p}" data-t="num" min="${min}" max="${max}" step="${step || 1}"></div>`; }
    function fSel(p, label, hint) { return `<div class="field"><label>${esc(label)}</label>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<select data-k="${p}" data-t="text">${THINK.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>`; }

    function settingsHTML() {
        return `
<div class="sec"><h3>프로필</h3><div class="card">
  <div class="profile-edit"><div class="avatar" id="s-ava"></div><div><button class="btn" id="s-pick">프로필 사진 고르기</button><div class="muted small">고른 사진은 암호화돼서 올라가요</div></div><input id="s-file" type="file" accept="image/*" hidden></div>
  ${fText('ai_name', 'AI 이름', '', '표유리')}
  ${fText('user_name', '나를 부르는 이름', 'AI가 나를 이렇게 불러요 (예: 누나, 효인 누나)', '')}
  ${fText('timezone', '시간대', '이 기기 시간대와 같아야 해요 (한국: Asia/Seoul)', 'Asia/Seoul')}
</div></div>

<div class="sec"><h3>프롬프트</h3><p class="muted small">칸 어디서든 <code>{ai}</code> <code>{user}</code>는 이름으로 바뀌어요.</p><div class="card">
  ${PROMPTS.map(([k, t, h, ph, r]) => fArea('prompt.' + k, t, h, ph, r)).join('')}
</div></div>

<div class="sec"><h3>AI</h3><div class="card">
  ${fArea('models.main', '편지용 모델', 'Google AI Studio의 모델 목록에서 이름을 복사해 넣으세요. 한 줄에 하나, 위에서부터 시도해요.', 'gemini-…', 2, 'lines')}
  ${fArea('models.light', '메시지용 모델', '메시지·답글·기억 정리에 써요. 한 줄에 하나.', 'gemini-…', 2, 'lines')}
  <div class="two">${fSel('think.chat', '생각 단계 · 메시지', '')}${fSel('think.letter', '생각 단계 · 편지', '')}</div>
  <div class="hint">높을수록 깊지만 느리고 무료 한도를 빨리 써요.</div>
  <div class="two">${fNum('temperature', '창의성', '0~2', 0, 2, 0.05)}${fNum('max_bubbles', '말풍선 최대', '1~8개', 1, 8, 1)}</div>
  <div class="field"><div class="switch"><label>한 문장씩 끊기</label><input type="checkbox" data-k="one_sentence" data-t="check"></div></div>
  <div class="two">${fNum('max_chat_replies_per_day', '하루 답장 한도', '', 1, 999, 1)}${fNum('max_letter_replies', '편지 답글 한도', '', 1, 50, 1)}</div>
  <div class="two">${fNum('memory_every', '기억 정리 주기', '메시지 N개마다', 5, 500, 1)}${fNum('memory_chars', '기억 길이', '글자 수', 100, 4000, 50)}</div>
  <div class="two">${fNum('history', '읽을 대화', '최근 N개', 5, 300, 1)}${fNum('history_days', '읽을 기간', '최근 N일', 1, 60, 1)}</div>
</div></div>

<div class="sec"><h3>기억</h3><div class="card">
  <div class="hint" id="m-info"></div>
  <div class="field"><textarea id="m-text" rows="6" placeholder="아직 정리된 기억이 없어요."></textarea></div>
  <div class="row-btns"><button class="btn primary" id="m-save">기억 저장</button><button class="btn" id="m-redo">지금 다시 정리</button></div>
  <div id="m-log"></div>
</div></div>

<div class="sec"><h3>보관함</h3><div class="card"><div class="hint">90일이 지난 대화는 월별로 보관돼요.</div><button class="btn" id="a-open">보관함 열기</button></div></div>

<div class="sec"><h3>이 기기</h3><div class="card">
  <div class="field"><label>저장소</label><div class="muted small" id="d-repo"></div></div>
  <div class="field"><label>열쇠</label><div class="keyshow" id="d-key">••••••••</div>
    <div class="row-btns"><button class="btn" id="d-keyshow">보기</button><button class="btn" id="d-keycopy">복사</button><button class="btn" id="d-keychg">열쇠 바꾸기</button></div></div>
  <div class="row-btns"><button class="btn" id="d-tokchg">토큰 바꾸기</button><button class="btn danger" id="d-tokdel">토큰 지우기</button></div>
  <div class="field"><a id="d-actions" target="_blank" rel="noopener noreferrer" class="small">Actions 기록 열기</a></div>
</div></div>`;
    }

    function dirtyPaths() { return LEAVES.filter(p => JSON.stringify(getPath(S.draft, p)) !== JSON.stringify(getPath(S.base, p))); }
    function updateDirty() { savebar.hidden = !dirtyPaths().length; }
    function fillSettings() {
        $$('[data-k]', settingsEl).forEach(el => {
            const v = getPath(S.draft, el.dataset.k);
            if (el.dataset.t === 'check') el.checked = !!v;
            else if (el.dataset.t === 'lines') el.value = (v || []).join('\n');
            else el.value = v == null ? '' : v;
            if (el.tagName === 'TEXTAREA') fit(el);
        });
        paintAva(); updateCounts();
    }
    function fit(el) { el.style.height = 'auto'; el.style.height = Math.max(44, el.scrollHeight + 2) + 'px'; }
    function updateCounts() { $$('[data-c]', settingsEl).forEach(c => { const el = $(`[data-k="${c.dataset.c}"]`, settingsEl); c.textContent = el ? el.value.length + '자' : ''; }); }
    function paintAva() {
        const a = $('#s-ava'); if (!a) return;
        const url = S.draftPhotoURL || S.photoURL;
        a.innerHTML = url ? `<img src="${esc(url)}" alt="">` : esc(Array.from(S.draft.ai_name || 'AI')[0] || 'A');
    }
    function renderMemory() {
        const mem = (S.chat.memory) || {}, el = $('#m-text'); if (!el) return;
        el.value = mem.summary || '';
        const every = cfgNum('memory_every');
        const since = S.chat.chat.filter(m => String(m.at) > String(mem.upto || '')).length;
        $('#m-info').textContent = `다음 정리까지 메시지 ${Math.max(0, every - since)}개` + (mem.edited ? ' · 직접 고친 기억' : '');
        $('#m-redo').disabled = S.memBusy; $('#m-redo').textContent = S.memBusy ? '정리하는 중…' : '지금 다시 정리';
        const log = (S.chat.memory_log || []).slice().reverse();
        $('#m-log').innerHTML = log.length ? '<h4 class="small muted">지난 기억</h4>' + log.map(x => `<details class="fold"><summary>${esc(String(x.at || '').slice(0, 16).replace('T', ' '))}</summary><pre>${esc(x.summary)}</pre></details>`).join('') : '';
        fit(el);
    }
    function renderSettings() {
        if (!S.base) {
            S.base = merged(S.cfg); S.draft = clone(S.base);
            if (!S.cfg.ai_name) S.draft.ai_name = '표유리';
            if (!S.cfg.user_name) S.draft.user_name = '누나';
        }
        // 고치는 중이면 그대로 두고, 아니면 새로 그림
        if (!settingsEl.firstChild || !S.settingsRendered) {
            settingsEl.innerHTML = settingsHTML(); S.settingsRendered = true;
        }
        fillSettings(); renderMemory(); updateDirty();
        $('#d-repo').textContent = Core.repo();
        $('#d-actions').href = `https://github.com/${Core.repo()}/actions`;
    }
    settingsEl.addEventListener('input', e => {
        const el = e.target.closest('[data-k]'); if (!el) return;
        const t = el.dataset.t; let v;
        if (t === 'check') v = el.checked;
        else if (t === 'lines') v = el.value.split('\n').map(s => s.trim()).filter(Boolean);
        else if (t === 'num') { v = el.value === '' ? getPath(DEF, el.dataset.k) : Number(el.value); if (!Number.isFinite(v)) return; }
        else v = el.value;
        setPath(S.draft, el.dataset.k, v);
        if (el.tagName === 'TEXTAREA') fit(el);
        updateCounts(); updateDirty();
        if (el.dataset.k === 'ai_name') paintAva();
    });
    settingsEl.addEventListener('change', e => {
        const el = e.target.closest('[data-t="num"]'); if (!el) return;
        const lo = Number(el.min), hi = Number(el.max); let v = Number(el.value);
        if (!Number.isFinite(v) || el.value === '') v = getPath(DEF, el.dataset.k);
        v = Math.min(hi, Math.max(lo, v)); el.value = v; setPath(S.draft, el.dataset.k, v); updateDirty();
    });
    $('#s-reset').onclick = () => { S.draft = clone(S.base); S.draftPhotoURL = ''; fillSettings(); updateDirty(); };
    $('#s-save').onclick = async () => {
        const paths = dirtyPaths(); if (!paths.length) return;
        const btn = $('#s-save'); btn.disabled = true; btn.textContent = '저장 중…';
        const vals = paths.map(p => [p, clone(getPath(S.draft, p))]);
        try {
            const next = await Core.modifyJSON(CONF, {}, d => { vals.forEach(([p, v]) => setPath(d, p, v)); return d; }, '설정');
            S.cfg = next || {}; S.base = merged(S.cfg); S.draft = clone(S.base); S.draftPhotoURL = '';
            fillSettings(); updateDirty(); paintHeader(); loadPhoto(); toast('저장했어요');
        } catch (e) { fail(e); }
        btn.disabled = false; btn.textContent = '저장';
    };
    settingsEl.addEventListener('click', async e => {
        const id = e.target.id;
        if (id === 's-pick') $('#s-file').click();
        else if (id === 'm-save') {
            const v = $('#m-text').value;
            try {
                await saveChat(d => { d.memory = Object.assign({}, d.memory, { summary: v, edited: true }); }, '기억 수정');
                S.chat.memory = Object.assign({}, S.chat.memory, { summary: v, edited: true }); renderMemory(); toast('기억을 저장했어요');
            } catch (er) { fail(er); }
        } else if (id === 'm-redo') {
            if (S.memBusy) return;
            S.memBusy = true; renderMemory();
            try {
                const old = S.chat.updated_at, r = await Core.runAI('memory');
                if (r === 'success') { S.chat = norm(await Core.reloadUntilChanged(CHAT, EMPTY(), old)); toast('기억을 다시 정리했어요'); }
                else toast('정리하지 못했어요. GitHub → Actions → ai 기록을 확인해 주세요', 4000);
            } catch (er) { fail(er); }
            S.memBusy = false; if (S.tab === 'settings') renderMemory();
        } else if (id === 'a-open') openArchive();
        else if (id === 'd-keyshow') { const k = $('#d-key'); const shown = k.dataset.on === '1'; k.dataset.on = shown ? '0' : '1'; k.textContent = shown ? '••••••••' : Core.keyText(); e.target.textContent = shown ? '보기' : '가리기'; }
        else if (id === 'd-keycopy') copyText(Core.keyText());
        else if (id === 'd-keychg') {
            const v = await textBox('열쇠 바꾸기', '', { single: true, password: true, note: '다른 기기에서 쓰던 열쇠를 붙여 넣어요. 틀리면 바뀌지 않아요.' });
            if (!v || !v.trim()) return;
            const old = Core.keyText(); Core.keyText(v.replace(/\s+/g, ''));
            try { await Core.readJSON(CHAT, EMPTY()); await Core.readJSON(CONF, {}); toast('열쇠를 바꿨어요'); await loadAll(); renderChat({ bottom: true }); renderSettings(); }
            catch (er) { Core.keyText(old); toast(er.code === 'badkey' ? '열쇠가 맞지 않아서 바꾸지 않았어요' : '확인하지 못했어요', 3000); }
        } else if (id === 'd-tokchg') {
            const v = await textBox('토큰 바꾸기', '', { single: true, password: true, note: 'Contents·Actions 읽기/쓰기 권한이 있는 새 토큰' });
            if (!v || !v.trim()) return;
            const old = Core.token(); Core.token(v.trim());
            try { await Core.api(''); toast('토큰을 바꿨어요'); } catch (er) { Core.token(old); toast('이 토큰은 쓸 수 없어요. 그대로 두었어요', 3000); }
        } else if (id === 'd-tokdel') {
            if (await confirmBox('이 기기에서 토큰을 지울까요? 다시 넣기 전에는 쓸 수 없어요.', '지우기', true)) { Core.token(''); showWizard(); }
        }
    });
    $('#settings').addEventListener('change', async e => {
        if (e.target.id !== 's-file') return;
        const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
        toast('사진을 올리는 중…', 8000);
        try { const up = await Core.uploadImage(f, 'profile'); S.draft.ai_photo = up.path; S.draftPhotoURL = up.url; paintAva(); updateDirty(); toast('사진을 골랐어요. 저장을 눌러 주세요'); }
        catch (er) { fail(er); }
    });

    async function openArchive() {
        let files = [];
        try { files = await Core.api('/contents/data/archive'); }
        catch (e) { if (e.status !== 404) { fail(e); return; } }
        files = (files || []).filter(f => /^chat-\d{4}-\d{2}\.json$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name));
        panel('보관함', '', files.length ? files.map(f => `<button class="hit" data-m="${esc(f.path)}"><div>${esc(f.name.slice(5, 9))}년 ${esc(String(Number(f.name.slice(10, 12))))}월</div></button>`).join('') : '<div class="empty">아직 보관된 대화가 없어요.</div>');
        $('#pl').addEventListener('click', async e => {
            const b = e.target.closest('[data-m]'); if (!b) return;
            try {
                const r = await Core.readJSON(b.dataset.m, { chat: [] });
                const list = (r.data.chat || []);
                panel(b.textContent.trim(), '', `<div class="msgs ro">${list.length ? bubblesHTML(list, { readonly: true }) : '<div class="empty">비어 있어요.</div>'}</div>`);
                $$('img[data-p]', $('#pl')).forEach(img => Core.imageURL(img.dataset.p).then(u => { if (u) img.src = u; }).catch(() => {}));
            } catch (er) { fail(er); }
        });
    }

    boot();
})();
