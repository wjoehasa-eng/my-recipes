/* 저장소 — 이 기기 브라우저(localStorage)에만 저장한다.
   - 레시피 한 건은 id 로 구분하고, 수정하면 updatedAt 이 바뀐다.
   - 지운 레시피는 deleted=true 로 남겨 둔다(시트에서 다시 내려와 되살아나지 않게).
   - 저장할 때 빈 목록으로 기존 기록을 덮어쓰지 않는다. */

const KEY = 'my_recipes_v1';
const CHECK_KEY = 'my_recipes_checks_v1';

export const CATEGORIES = [
  '한식', '중식', '일식', '양식', '면·파스타', '국·찌개',
  '반찬·덮밥', '분식·야식', '베이킹·디저트', '기타',
];

export const DEFAULT_TAGS = [
  '10분완성', '아이반찬', '술안주', '손님초대', '에어프라이어', '원팬', '자취요리',
  '도시락', '냉장고파먹기', '주말요리',
];

export function uid(prefix = 'r') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** '2026-12-06T11:00:00' 과 '2026-12-06 11:00' 을 같은 기준(밀리초)으로 비교한다.
 *  문자열로만 비교하면 'T'(84)와 ' '(32) 때문에 시트에 새로 들어온 레시피가 밀릴 수 있다. */
export function tsVal(v) {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime();
  const s = String(v).trim();
  if (!s) return 0;
  const d = new Date(s.replace(' ', 'T'));
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

export function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' +
    p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

export function normTag(t) {
  return String(t == null ? '' : t).replace(/[#\s]+/g, ' ').trim().replace(/^#/, '').slice(0, 16);
}

export function normalize(r) {
  if (!r || typeof r !== 'object') return null;
  const id = String(r.id || '').trim() || uid();
  const tags = Array.isArray(r.tags) ? r.tags : String(r.tags || '').split(',');
  const cleanTags = [];
  for (const t of tags) {
    const v = normTag(t);
    if (v && cleanTags.indexOf(v) < 0) cleanTags.push(v);
  }
  const ingredients = toLines(r.ingredients != null ? r.ingredients : r.ingredientsJson);
  const steps = toLines(r.steps != null ? r.steps : r.stepsJson);
  const title = String(r.title == null ? '' : r.title).trim().slice(0, 120);
  const youtubeUrl = String(r.youtubeUrl || '').trim();
  if (!title && !youtubeUrl) return null;
  const rating = Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0)));
  const cookTime = Math.max(0, Math.min(1440, Math.round(Number(r.cookTime) || 0)));
  return {
    id,
    title: title || '제목 없는 레시피',
    category: CATEGORIES.indexOf(r.category) >= 0 ? r.category : '기타',
    tags: cleanTags,
    youtubeUrl,
    thumbnailUrl: String(r.thumbnailUrl || '').trim(),
    channel: String(r.channel == null ? '' : r.channel).trim().slice(0, 60),
    cookTime,
    rating,
    summary: String(r.summary == null ? '' : r.summary).trim().slice(0, 240),
    ingredients,
    steps,
    tips: String(r.tips == null ? '' : r.tips).replace(/\r\n/g, '\n').trim().slice(0, 3000),
    createdAt: String(r.createdAt || '') || nowIso(),
    updatedAt: String(r.updatedAt || '') || nowIso(),
    deleted: r.deleted === true || String(r.deleted).toLowerCase() === 'true',
  };
}

function toLines(v) {
  if (Array.isArray(v)) {
    return v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 80);
  }
  const s = String(v == null ? '' : v);
  let arr = null;
  if (/^\s*\[/.test(s)) {
    try { arr = JSON.parse(s); } catch (e) { arr = null; }
  }
  if (Array.isArray(arr)) {
    return arr.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 80);
  }
  return s.split('\n').map((x) => x.replace(/^\s*[-•\d.\u2460-\u2469]+\s*/, '').trim()).filter(Boolean).slice(0, 80);
}

/* ---------- 읽기 / 쓰기 ---------- */

export function load() {
  let list = [];
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed;
  } catch (e) { list = []; }
  const out = [];
  for (const r of list) {
    const clean = normalize(r);
    if (clean) out.push(clean);
  }
  out.sort((a, b) => (tsVal(a.createdAt) < tsVal(b.createdAt) ? 1 : tsVal(a.createdAt) > tsVal(b.createdAt) ? -1 : 0));
  return out;
}

export function saveAll(list) {
  const arr = (list || []).filter(Boolean);
  try {
    localStorage.setItem(KEY, JSON.stringify(arr));
    return true;
  } catch (e) {
    return false;
  }
}

/** 한 건 저장(있으면 갱신, 없으면 추가). 저장된 목록을 돌려준다. */
export function upsert(list, recipe) {
  const clean = normalize(recipe);
  if (!clean) return list;
  clean.updatedAt = nowIso();
  const out = list.slice();
  const i = out.findIndex((r) => r.id === clean.id);
  if (i >= 0) {
    clean.createdAt = out[i].createdAt || clean.createdAt;
    out[i] = clean;
  } else {
    out.unshift(clean);
  }
  out.sort((a, b) => (tsVal(a.createdAt) < tsVal(b.createdAt) ? 1 : tsVal(a.createdAt) > tsVal(b.createdAt) ? -1 : 0));
  return out;
}

export function removeById(list, id) {
  const at = nowIso();
  return list.map((r) => (r.id === id ? { ...r, deleted: true, updatedAt: at } : r));
}

export function visible(list) {
  return (list || []).filter((r) => r && !r.deleted);
}

/* ---------- 합치기 (시트 ↔ 기기) ---------- */

/** id 기준으로 합친다. 같은 id 는 updatedAt 이 더 최근인 쪽을 남기고,
 *  어느 쪽에도 없는 기록을 지우지 않는다. */
export function merge(local, remote) {
  const map = new Map();
  for (const r of local || []) {
    if (r && r.id) map.set(r.id, r);
  }
  let added = 0;
  let updated = 0;
  for (const r of remote || []) {
    const clean = normalize(r);
    if (!clean) continue;
    const mine = map.get(clean.id);
    if (!mine) {
      map.set(clean.id, clean);
      if (!clean.deleted) added += 1;
    } else if (tsVal(clean.updatedAt) > tsVal(mine.updatedAt)) {
      map.set(clean.id, { ...mine, ...clean });
      updated += 1;
    }
  }
  const out = Array.from(map.values());
  out.sort((a, b) => (tsVal(a.createdAt) < tsVal(b.createdAt) ? 1 : tsVal(a.createdAt) > tsVal(b.createdAt) ? -1 : 0));
  return { list: out, added, updated };
}

/* ---------- 백업 ---------- */

export function buildBackup(list) {
  return {
    app: 'my-recipes',
    version: 1,
    exportedAt: new Date().toISOString(),
    count: visible(list).length,
    recipes: list,
  };
}

/** 백업 JSON 문자열을 읽는다. 배열만 온 파일도 받는다.
 *  { recipes, error } — 레시피가 하나도 없으면 error 를 채운다. */
export function parseBackup(text) {
  let data = null;
  const s = String(text || '').trim();
  if (!s) return { recipes: [], error: '내용이 비어 있어요' };
  try { data = JSON.parse(s); } catch (e) {
    return { recipes: [], error: 'JSON 형식이 아니에요' };
  }
  let arr = null;
  if (Array.isArray(data)) arr = data;
  else if (data && Array.isArray(data.recipes)) arr = data.recipes;
  else if (data && Array.isArray(data.rows)) arr = data.rows;
  if (!arr) return { recipes: [], error: '레시피 목록을 찾지 못했어요' };
  const out = [];
  for (const r of arr) {
    const clean = normalize(r);
    if (clean) out.push(clean);
  }
  if (!out.length) return { recipes: [], error: '담긴 레시피가 없어요' };
  return { recipes: out, error: '' };
}

/* ---------- 조리 중 체크 상태 (이 기기에서만, 세션 동안) ---------- */

let checks = {};
try { checks = JSON.parse(sessionStorage.getItem(CHECK_KEY) || '{}') || {}; } catch (e) { checks = {}; }

export function getChecks(id) {
  const c = checks[id] || {};
  return { ingredients: c.ingredients || [], steps: c.steps || [] };
}

export function setCheck(id, kind, index, on) {
  const cur = checks[id] || { ingredients: [], steps: [] };
  const arr = new Set(cur[kind] || []);
  if (on) arr.add(index); else arr.delete(index);
  cur[kind] = Array.from(arr);
  checks[id] = cur;
  try { sessionStorage.setItem(CHECK_KEY, JSON.stringify(checks)); } catch (e) {}
}

export function clearChecks(id) {
  checks[id] = { ingredients: [], steps: [] };
  try { sessionStorage.setItem(CHECK_KEY, JSON.stringify(checks)); } catch (e) {}
}
