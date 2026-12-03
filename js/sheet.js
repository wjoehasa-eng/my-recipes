/* 비공개 구글 시트(Apps Script 웹 앱) 연동
   - 앱 코드에는 어떤 시트 주소도 들어 있지 않다. 링크의 #s= 값이나
     사용자가 설정에 붙여넣은 주소로만 받아 이 기기 브라우저에만 보관한다.
   - 읽기는 JSONP(action=load), 쓰기는 POST(text/plain, no-cors)로 보낸다.
     쓰기 응답은 브라우저가 가려 주므로, 보낸 뒤 다시 읽어 확인할 수 있다.
   - 받아온 기록은 id 기준으로 합치고, 기기에 있는 기록을 지우거나 덮지 않는다. */

const KEY = 'my_recipes_sheet_url_v1';
const HASH_KEYS = ['s', 'sync'];

function isUrl(u) {
  return typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u);
}

export function getSheetUrl() {
  try {
    const v = localStorage.getItem(KEY);
    return isUrl(v) ? v : null;
  } catch (e) { return null; }
}

export function setSheetUrl(url) {
  if (!isUrl(url)) return false;
  try { localStorage.setItem(KEY, String(url).trim()); return true; } catch (e) { return false; }
}

export function clearSheetUrl() {
  try { localStorage.removeItem(KEY); } catch (e) {}
}

function b64decode(s) {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 링크에 담긴 값 하나를 https 주소로 풀어 본다. 못 풀면 null. */
export function normalizeSheetUrl(raw) {
  if (!raw) return null;
  let v = String(raw).trim();
  if (v.startsWith('#')) v = v.slice(1);
  const eq = v.indexOf('=');
  if (eq > 0 && HASH_KEYS.indexOf(v.slice(0, eq).toLowerCase()) >= 0) v = v.slice(eq + 1);
  if (!v) return null;
  if (isUrl(v)) return v;
  try {
    const dec = decodeURIComponent(v);
    if (isUrl(dec)) return dec;
  } catch (e) {}
  try {
    const dec = b64decode(v);
    if (isUrl(dec)) return dec;
  } catch (e) {}
  return null;
}

/** 지금 주소창의 #s=... (?s=...) 에서 시트 주소를 읽는다.
 *  찾으면 이 기기에 저장하고 주소창에서는 지운다(다시 새로고침해도 깔끔하게). */
export function captureFromLocation() {
  if (typeof location === 'undefined') return null;
  let found = null;

  const hash = (location.hash || '').replace(/^#/, '');
  if (hash) {
    for (const p of hash.split('&')) {
      const eq = p.indexOf('=');
      if (eq < 0) continue;
      if (HASH_KEYS.indexOf(p.slice(0, eq).toLowerCase()) >= 0) {
        found = normalizeSheetUrl(p.slice(eq + 1));
        if (found) break;
      }
    }
  }
  if (!found && location.search) {
    try {
      const sp = new URLSearchParams(location.search);
      for (const k of HASH_KEYS) {
        if (sp.has(k)) {
          found = normalizeSheetUrl(sp.get(k));
          if (found) break;
        }
      }
    } catch (e) {}
  }
  if (!found) return null;
  setSheetUrl(found);

  try {
    const u = new URL(location.href);
    u.hash = '';
    for (const k of HASH_KEYS) u.searchParams.delete(k);
    history.replaceState(null, '', u.pathname + (u.search || ''));
  } catch (e) {}
  return found;
}

/** 이 기기에서 다시 열 수 있는 연결 링크 */
export function buildSheetLink(url) {
  const base = location.origin + location.pathname;
  return base + '#s=' + b64encode(url);
}

/* ---------- 주고받기 ---------- */

function jsonp(url, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    const cb = 'myRecipesCb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const qs = Object.keys(params || {})
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    const s = document.createElement('script');
    let done = false;
    const timer = setTimeout(() => {
      if (!done) { done = true; cleanup(); reject(new Error('응답이 없어요 (시간 초과)')); }
    }, timeoutMs || 15000);
    function cleanup() {
      clearTimeout(timer);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      if (s.parentNode) s.parentNode.removeChild(s);
    }
    window[cb] = (data) => { if (done) return; done = true; cleanup(); resolve(data); };
    s.onerror = () => { if (done) return; done = true; cleanup(); reject(new Error('시트에 연결하지 못했어요')); };
    s.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + (qs ? qs + '&' : '') + 'callback=' + cb;
    document.body.appendChild(s);
  });
}

export function toWire(r) {
  return {
    id: String(r.id || ''),
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || ''),
    title: String(r.title || ''),
    category: String(r.category || ''),
    tags: (r.tags || []).join(','),
    youtubeUrl: String(r.youtubeUrl || ''),
    /* 큰 사진(data:)은 시트 칸 한도를 넘으므로 올리지 않는다. 이 기기에는 그대로 남는다. */
    thumbnailUrl: /^data:/i.test(r.thumbnailUrl || '') && (r.thumbnailUrl || '').length > 45000 ? '' : String(r.thumbnailUrl || ''),
    channel: String(r.channel || ''),
    cookTime: Number(r.cookTime) || 0,
    rating: Number(r.rating) || 0,
    summary: String(r.summary || ''),
    ingredientsJson: JSON.stringify(r.ingredients || []),
    stepsJson: JSON.stringify(r.steps || []),
    tips: String(r.tips || ''),
    deleted: !!r.deleted,
  };
}

export function fromWire(w) {
  if (!w || !w.id) return null;
  const tags = Array.isArray(w.tags) ? w.tags : String(w.tags || '').split(',');
  return {
    id: String(w.id),
    createdAt: String(w.createdAt || ''),
    updatedAt: String(w.updatedAt || ''),
    title: String(w.title || ''),
    category: String(w.category || ''),
    tags,
    youtubeUrl: String(w.youtubeUrl || ''),
    thumbnailUrl: String(w.thumbnailUrl || ''),
    channel: String(w.channel || ''),
    cookTime: Number(w.cookTime) || 0,
    rating: Number(w.rating) || 0,
    summary: String(w.summary || ''),
    ingredients: parseList(w.ingredientsJson),
    steps: parseList(w.stepsJson),
    tips: String(w.tips || ''),
    deleted: w.deleted === true || String(w.deleted).toLowerCase() === 'true',
  };
}

function parseList(v) {
  if (Array.isArray(v)) return v;
  const s = String(v == null ? '' : v);
  if (!s) return [];
  try {
    const arr = JSON.parse(s);
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

/** 시트에서 레시피를 읽어 온다. { rows, count } — 실패는 throw. */
export async function pullSheet(url) {
  if (!isUrl(url)) throw new Error('시트 주소를 확인해 주세요');
  const res = await jsonp(url, { action: 'load' });
  if (!res || res.ok === false) throw new Error((res && res.error) || '시트에서 불러오지 못했어요');
  const list = Array.isArray(res.rows) ? res.rows : [];
  const rows = [];
  for (const w of list) {
    const r = fromWire(w);
    if (r) rows.push(r);
  }
  return { rows, count: rows.length, sheetUpdatedAt: res.updatedAt || '' };
}

/** 레시피 한 건(또는 여러 건)을 시트에 올린다(있으면 갱신). 응답은 읽지 않는다. */
export async function pushRows(url, recipes) {
  if (!isUrl(url)) throw new Error('시트 주소를 확인해 주세요');
  const rows = (recipes || []).map(toWire).filter(Boolean);
  if (!rows.length) return { sent: 0 };
  await fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    cache: 'no-store',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'upsert', app: 'my-recipes', rows }),
  });
  return { sent: rows.length };
}

/** 레시피 한 건을 시트에서 지운다(행 삭제). */
export async function pushDelete(url, id) {
  if (!isUrl(url)) throw new Error('시트 주소를 확인해 주세요');
  await fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    cache: 'no-store',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'delete', app: 'my-recipes', id: String(id || '') }),
  });
  return { deleted: id };
}
