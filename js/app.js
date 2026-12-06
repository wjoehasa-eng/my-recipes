/* 나의 레시피 — 화면과 동작 */
import * as store from './store.js';
import * as sheet from './sheet.js';
import { parseYouTube, fetchOEmbed } from './youtube.js';

const viewEl = document.getElementById('view');
const overlayRoot = document.getElementById('overlayRoot');
const syncbar = document.getElementById('syncbar');
const toastEl = document.getElementById('toast');
const photoInput = document.getElementById('photoInput');
const jsonInput = document.getElementById('jsonInput');
const fab = document.getElementById('btnAdd');

const state = {
  list: store.load(),
  query: '',
  category: '전체',
  channel: '전체',
  tags: [],
  sort: 'new',
  screen: { name: 'feed' },
  feedScroll: 0,
  sheetUrl: sheet.getSheetUrl(),
  sheetState: sheet.getSheetUrl() ? 'on' : 'off',
  sheetError: '',
};

let editing = null;   // 편집 중인 초안
let pendingYt = '';   // oEmbed 응답이 늦게 와도 최신 입력만 반영

/* ── 작은 도구 ─────────────────────────────────────── */

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toast(msg, ms = 2400) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('is-on'), ms);
}

function stars(r) {
  const n = Math.max(0, Math.min(5, Math.round(Number(r) || 0)));
  if (!n) return '';
  return '★'.repeat(n) + (n < 5 ? '<span class="stars--empty">' + '★'.repeat(5 - n) + '</span>' : '');
}

function heroImg(r, cls) {
  const src = r.thumbnailUrl || '';
  if (!src) {
    return `<div class="${cls} card__hero--empty" aria-hidden="true">🍽️</div>`;
  }
  return `<div class="${cls}"><img src="${esc(src)}" alt="${esc(r.title)} 완성 사진" loading="lazy"></div>`;
}

/* ── 목록 계산 ─────────────────────────────────────── */

function filtered() {
  const q = state.query.trim().toLowerCase();
  let list = store.visible(state.list);
  if (state.category !== '전체') list = list.filter((r) => r.category === state.category);
  if (state.channel !== '전체') list = list.filter((r) => (r.channel || '').trim() === state.channel);
  if (state.tags.length) {
    list = list.filter((r) => state.tags.every((t) => (r.tags || []).indexOf(t) >= 0));
  }
  if (q) {
    list = list.filter((r) => {
      const hay = [r.title, r.summary, r.channel, (r.tags || []).join(' '), (r.ingredients || []).join(' ')]
        .join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  const sorted = list.slice();
  if (state.sort === 'rating') {
    sorted.sort((a, b) => (b.rating - a.rating) || (a.createdAt < b.createdAt ? 1 : -1));
  } else if (state.sort === 'time') {
    sorted.sort((a, b) => {
      const at = a.cookTime || 9999;
      const bt = b.cookTime || 9999;
      return at - bt || (a.createdAt < b.createdAt ? 1 : -1);
    });
  } else {
    sorted.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  return sorted;
}

function usedChannels() {
  const count = new Map();
  for (const r of store.visible(state.list)) {
    const ch = String(r.channel || '').trim();
    if (ch) count.set(ch, (count.get(ch) || 0) + 1);
  }
  return Array.from(count.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map((x) => ({ name: x[0], count: x[1] }));
}

function usedTags() {
  const count = new Map();
  for (const r of store.visible(state.list)) {
    for (const t of r.tags || []) count.set(t, (count.get(t) || 0) + 1);
  }
  return Array.from(count.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
}

/* ── 피드 ──────────────────────────────────────────── */

function renderFeed() {
  const all = store.visible(state.list);
  const channels = usedChannels();
  const tags = usedTags();
  viewEl.innerHTML = `
    <div class="toolbar">
      <div class="search">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.2 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        <input id="q" type="search" inputmode="search" placeholder="제목이나 재료로 찾기" value="${esc(state.query)}" aria-label="레시피 검색">
        ${state.query ? '<button class="search__clear" type="button" data-action="clear-q" aria-label="검색어 지우기">✕</button>' : ''}
      </div>
      <div class="chiprow" role="group" aria-label="음식 분류">
        ${['전체', ...store.CATEGORIES].map((c) => `
          <button class="chip" type="button" data-action="pick-cat" data-cat="${esc(c)}"
            aria-pressed="${state.category === c}">${esc(c)}</button>`).join('')}
      </div>
      ${channels.length ? `
      <div class="chiprow chiprow--channel" role="group" aria-label="인물별 분류">
        <button class="chip chip--channel" type="button" data-action="pick-channel" data-channel="전체"
          aria-pressed="${state.channel === '전체'}">👨‍🍳 전체 인물</button>
        ${channels.map((ch) => `
          <button class="chip chip--channel" type="button" data-action="pick-channel" data-channel="${esc(ch.name)}"
            aria-pressed="${state.channel === ch.name}">${esc(ch.name)} <span class="chip__cnt">${ch.count}</span></button>`).join('')}
      </div>` : ''}
      ${tags.length ? `
      <div class="tagline" role="group" aria-label="상황 태그">
        ${tags.map((t) => `
          <button class="chip chip--tag" type="button" data-action="pick-tag" data-tag="${esc(t)}"
            aria-pressed="${state.tags.indexOf(t) >= 0}">#${esc(t)}</button>`).join('')}
      </div>` : ''}
      <div class="filterline">
        <span class="count" id="count"></span>
        <div class="selectwrap">
          <select id="sortFilter" aria-label="정렬">
            <option value="new"${state.sort === 'new' ? ' selected' : ''}>최신순</option>
            <option value="rating"${state.sort === 'rating' ? ' selected' : ''}>별점 높은 순</option>
            <option value="time"${state.sort === 'time' ? ' selected' : ''}>조리시간 짧은 순</option>
          </select>
        </div>
      </div>
    </div>
    <div class="feed" id="feedList"></div>
  `;
  renderList();
}

function emptyBlock() {
  return `
    <div class="empty" style="grid-column:1/-1">
      <div class="empty__emoji">🍳</div>
      <div class="empty__title">첫 레시피를 담아 보세요</div>
      <p class="empty__text">유튜브 주소만 붙여넣으면<br>제목·채널·완성 사진이 자동으로 채워져요.</p>
      <button class="empty__btn" type="button" data-action="add">레시피 추가하기</button>
    </div>`;
}

function cardHtml(r) {
  const yt = r.youtubeUrl || '';
  return `
    <article class="card" data-action="open" data-id="${esc(r.id)}" tabindex="0" role="button" aria-label="${esc(r.title)}">
      ${heroImg(r, 'card__hero')}
      <div class="card__body">
        <div class="card__meta">
          ${r.category ? `<span class="badge">${esc(r.category)}</span>` : ''}
          ${r.cookTime ? `<span class="meta-item">⏱ ${r.cookTime}분</span>` : ''}
          ${r.rating ? `<span class="stars" aria-label="별점 ${r.rating}">${stars(r.rating)}</span>` : ''}
        </div>
        <h3 class="card__title">${esc(r.title)}</h3>
        ${r.summary ? `<p class="card__summary">${esc(r.summary)}</p>` : ''}
        ${(r.tags || []).length ? `<div class="card__tags">${r.tags.slice(0, 3).map((t) => `<span class="tagpill">#${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="card__foot">
          <span class="card__channel">${esc(r.channel || '')}</span>
          ${yt ? `<a class="yt-btn" href="${esc(yt)}" target="_blank" rel="noopener noreferrer">▶ 유튜브 보기</a>` : ''}
        </div>
      </div>
    </article>`;
}

function renderList() {
  const holder = document.getElementById('feedList');
  if (!holder) return;
  const list = filtered();
  const countEl = document.getElementById('count');
  if (countEl) {
    const total = store.visible(state.list).length;
    countEl.textContent = list.length === total ? `모두 ${total}개` : `${list.length}개 / 전체 ${total}개`;
  }
  if (!store.visible(state.list).length) {
    holder.innerHTML = emptyBlock();
    return;
  }
  if (!list.length) {
    holder.innerHTML = `
      <div class="empty" style="grid-column:1/-1">
        <div class="empty__emoji">🔍</div>
        <div class="empty__title">조건에 맞는 레시피가 없어요</div>
        <p class="empty__text">검색어나 분류를 바꿔 보세요.</p>
        <button class="empty__btn" type="button" data-action="reset-filter">필터 초기화</button>
      </div>`;
    return;
  }
  holder.innerHTML = list.map(cardHtml).join('');
}

/* ── 상세 ──────────────────────────────────────────── */

function renderDetail() {
  const r = state.list.find((x) => x.id === state.screen.id && !x.deleted);
  if (!r) { state.screen = { name: 'feed' }; renderFeed(); return; }
  const checks = store.getChecks(r.id);
  const ing = r.ingredients || [];
  const steps = r.steps || [];

  viewEl.innerHTML = `
    <div class="detail">
      <div class="detail__top">
        <button class="detail__back" type="button" data-action="back" aria-label="뒤로">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="detail__top-title">${esc(r.title)}</div>
      </div>

      <div class="hero${r.thumbnailUrl ? '' : ' hero--empty'}">
        ${r.thumbnailUrl
          ? `<img src="${esc(r.thumbnailUrl)}" alt="${esc(r.title)} 완성 사진">`
          : '<div class="hero__empty" aria-hidden="true">🍽️</div>'}
      </div>

      <div class="detail__head">
        <div class="detail__badges">
          <span class="badge">${esc(r.category)}</span>
          ${r.cookTime ? `<span class="badge badge--orange">⏱ ${r.cookTime}분</span>` : ''}
          ${r.rating ? `<span class="stars" aria-label="별점 ${r.rating}점">${stars(r.rating)}</span>` : ''}
        </div>
        <h2 class="detail__title">${esc(r.title)}</h2>
        ${r.summary ? `<p class="detail__sub">${esc(r.summary)}</p>` : ''}
        <div class="detail__stats">
          ${r.channel ? `<span>📺 ${esc(r.channel)}</span>` : ''}
          ${(r.tags || []).map((t) => `<span>#${esc(t)}</span>`).join('')}
        </div>
        ${r.youtubeUrl
          ? `<a class="detail__cta" href="${esc(r.youtubeUrl)}" target="_blank" rel="noopener noreferrer">▶ 유튜브 원본 영상 보기</a>`
          : '<div class="detail__cta detail__cta--muted">유튜브 주소가 없어요</div>'}
      </div>

      <section class="panel">
        <div class="panel__head">
          <div class="panel__title">🧺 재료 <small>${ing.length}가지</small></div>
          ${ing.length ? '<button class="panel__action" type="button" data-action="reset-checks" data-kind="ingredients">체크 초기화</button>' : ''}
        </div>
        ${ing.length
          ? ing.map((it, i) => `
            <label class="check">
              <input type="checkbox" data-kind="ingredients" data-index="${i}" ${checks.ingredients.indexOf(i) >= 0 ? 'checked' : ''}>
              <span class="check__box"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
              <span class="check__text">${esc(it)}</span>
            </label>`).join('')
          : '<p class="muted" style="font-size:14px">적어 둔 재료가 없어요. 수정에서 채울 수 있어요.</p>'}
      </section>

      <section class="panel">
        <div class="panel__head">
          <div class="panel__title">🍳 조리 순서 <small>${steps.length}단계</small></div>
          ${steps.length ? '<button class="panel__action" type="button" data-action="reset-checks" data-kind="steps">체크 초기화</button>' : ''}
        </div>
        ${steps.length
          ? steps.map((it, i) => `
            <label class="check">
              <input type="checkbox" data-kind="steps" data-index="${i}" ${checks.steps.indexOf(i) >= 0 ? 'checked' : ''}>
              <span class="check__num">${i + 1}</span>
              <span class="check__text">${esc(it)}</span>
            </label>`).join('')
          : '<p class="muted" style="font-size:14px">적어 둔 순서가 없어요. 수정에서 채울 수 있어요.</p>'}
      </section>

      <section class="panel">
        <div class="panel__head"><div class="panel__title">💡 나의 성공 팁</div></div>
        <p class="tips">${esc(r.tips || '')}</p>
      </section>

      <div class="detail__actions">
        <button class="btn" type="button" data-action="edit" data-id="${esc(r.id)}">수정</button>
        <button class="btn btn--danger" type="button" data-action="delete" data-id="${esc(r.id)}">삭제</button>
      </div>
    </div>
  `;
  window.scrollTo({ top: 0 });
}

/* ── 화면 전환 ─────────────────────────────────────── */

function render() {
  if (state.screen.name === 'detail') renderDetail();
  else renderFeed();
  const inDetail = state.screen.name === 'detail';
  document.querySelector('.appbar').hidden = inDetail;
  fab.hidden = inDetail;
  renderSyncState();
}

function renderSyncState() {
  if (state.sheetState === 'error') {
    const detail = String(state.sheetError || '');
    const msg = detail && !/연결하지 못했/.test(detail)
      ? `시트 연결에 문제가 있어요 · ${detail}`
      : '시트에 연결하지 못했어요';
    syncbar.hidden = false;
    syncbar.className = 'syncbar';
    syncbar.innerHTML = `⚠️ ${esc(msg)} <button type="button" data-action="sync-now" style="font-weight:800;color:inherit;text-decoration:underline;margin-left:4px">다시 시도</button>`;
  } else {
    syncbar.hidden = true;
  }
}

/* ── 편집기 ────────────────────────────────────────── */

function openEditor(recipe) {
  const isNew = !recipe;
  const r = recipe || { category: '한식', tags: [], rating: 0, ingredients: [], steps: [] };
  editing = {
    id: r.id || '',
    createdAt: r.createdAt || '',
    category: r.category || '한식',
    tags: (r.tags || []).slice(),
    rating: Number(r.rating) || 0,
    photo: r.thumbnailUrl || '',
    photoOwn: false,
    ytId: '',
  };
  const offCat = store.CATEGORIES.indexOf(editing.category) < 0;
  if (offCat) editing.category = '한식';

  const tagOptions = Array.from(new Set([...store.DEFAULT_TAGS, ...editing.tags]));

  overlayRoot.innerHTML = `
  <div class="editor" role="dialog" aria-modal="true" aria-label="${isNew ? '레시피 추가' : '레시피 수정'}">
    <div class="editor__bar">
      <button class="editor__cancel" type="button" data-action="editor-cancel">취소</button>
      <div class="editor__bar-title">${isNew ? '레시피 추가' : '레시피 수정'}</div>
      <button class="editor__save" type="button" data-action="editor-save">저장</button>
    </div>
    <div class="editor__scroll">
      <div class="editor__inner">

        <div class="field">
          <label for="edYt">유튜브 주소</label>
          <input class="input" id="edYt" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=..." value="${esc(r.youtubeUrl || '')}">
          <small class="hint">주소를 넣으면 완성 사진·제목·채널을 자동으로 채워요.</small>
        </div>

        <div class="field">
          <label>완성 사진</label>
          <div class="thumbrow">
            <div class="thumbprev" id="edThumbPrev">${editing.photo ? `<img src="${esc(editing.photo)}" alt="">` : '🍽️'}</div>
            <button class="btn btn--ghost" type="button" data-action="pick-photo">사진 올리기</button>
          </div>
          <input class="input" id="edThumbUrl" type="url" inputmode="url" placeholder="또는 이미지 주소 붙여넣기" value="${esc(/^data:/i.test(editing.photo) ? '' : editing.photo)}">
        </div>

        <div class="field">
          <label for="edTitle">제목</label>
          <input class="input" id="edTitle" type="text" placeholder="예) 간장버터 감자조림" value="${esc(r.title || '')}" maxlength="120">
        </div>

        <div class="field">
          <label for="edChannel">유튜브 채널</label>
          <input class="input" id="edChannel" type="text" placeholder="자동으로 채워져요" value="${esc(r.channel || '')}" maxlength="60">
        </div>

        <div class="field">
          <label>음식 분류</label>
          <div class="pickrow" id="edCats">
            ${store.CATEGORIES.map((c) => `<button class="pick" type="button" data-action="pick-cat-edit" data-cat="${esc(c)}" aria-pressed="${c === editing.category}">${esc(c)}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <label>상황 태그 <small class="hint" style="font-weight:600">여러 개 고를 수 있어요</small></label>
          <div class="pickrow" id="edTags">
            ${tagOptions.map((t) => `<button class="pick pick--tag" type="button" data-action="pick-tag-edit" data-tag="${esc(t)}" aria-pressed="${editing.tags.indexOf(t) >= 0}">#${esc(t)}</button>`).join('')}
          </div>
          <div style="display:flex;gap:8px">
            <input class="input" id="edTagNew" type="text" placeholder="직접 입력 (예: 캠핑요리)" maxlength="16">
            <button class="btn btn--ghost" type="button" data-action="add-tag" style="flex:none;padding:0 16px">추가</button>
          </div>
        </div>

        <div class="fieldrow">
          <div class="field">
            <label for="edCook">조리 시간</label>
            <input class="input" id="edCook" type="number" inputmode="numeric" min="0" max="1440" step="5" placeholder="분" value="${r.cookTime ? r.cookTime : ''}">
          </div>
          <div class="field">
            <label>별점</label>
            <div class="starpick" id="edStars">
              ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-action="pick-rate" data-rate="${n}" aria-pressed="${n <= editing.rating}" aria-label="${n}점">★</button>`).join('')}
              <span class="starpick__label" id="edRateLabel">${editing.rating ? editing.rating + '점' : '아직'}</span>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="edSummary">한 줄 요약</label>
          <input class="input" id="edSummary" type="text" placeholder="예) 밥에 비벼 먹으면 딱이에요" value="${esc(r.summary || '')}" maxlength="240">
        </div>

        <div class="field">
          <label for="edIng">재료 <small class="hint" style="font-weight:600">한 줄에 하나씩</small></label>
          <textarea class="textarea" id="edIng" placeholder="감자 3개&#10;간장 2큰술&#10;버터 1큰술">${esc((r.ingredients || []).join('\n'))}</textarea>
        </div>

        <div class="field">
          <label for="edSteps">조리 순서 <small class="hint" style="font-weight:600">한 줄에 한 단계</small></label>
          <textarea class="textarea" id="edSteps" placeholder="감자를 한입 크기로 썰어요&#10;기름 두른 팬에 노릇하게 볶아요&#10;간장과 버터를 넣고 졸여요">${esc((r.steps || []).join('\n'))}</textarea>
        </div>

        <div class="field">
          <label for="edTips">나의 성공 팁 / 메모</label>
          <textarea class="textarea" id="edTips" placeholder="간 조절, 불 세기, 대체 재료 등 다음에 또 성공하려면?">${esc(r.tips || '')}</textarea>
        </div>

      </div>
    </div>
  </div>`;

  // 유튜브 주소 자동 채우기
  const ytInput = document.getElementById('edYt');
  let timer = null;
  ytInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => applyYouTube(ytInput.value), 450);
  });
  if (ytInput.value) applyYouTube(ytInput.value, false);

  const thumbUrl = document.getElementById('edThumbUrl');
  thumbUrl.addEventListener('change', () => {
    const v = thumbUrl.value.trim();
    editing.photo = v;
    editing.photoOwn = !!v;
    setThumbPreview(v);
  });

  const tagNew = document.getElementById('edTagNew');
  tagNew.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addTagFromInput(); }
  });

  document.body.style.overflow = 'hidden';
  document.querySelector('.editor__scroll').scrollTop = 0;
}

function setThumbPreview(src) {
  const box = document.getElementById('edThumbPrev');
  if (!box) return;
  box.innerHTML = src ? `<img src="${esc(src)}" alt="">` : '🍽️';
}

async function applyYouTube(raw, force = false) {
  const yt = parseYouTube(raw);
  if (!yt) return;
  editing.ytId = yt.id;
  const titleEl = document.getElementById('edTitle');
  const chEl = document.getElementById('edChannel');
  if (!editing.photoOwn) {
    editing.photo = yt.thumb;
    const urlEl = document.getElementById('edThumbUrl');
    if (urlEl) urlEl.value = yt.thumb;
    setThumbPreview(yt.thumb);
  }
  pendingYt = yt.id;
  const info = await fetchOEmbed(yt.id);
  if (!info || pendingYt !== yt.id) return;
  const t = document.getElementById('edTitle');
  const c = document.getElementById('edChannel');
  if (t && (!t.value.trim() || force)) t.value = info.title;
  if (c && (!c.value.trim() || force)) c.value = info.channel;
}

function addTagFromInput() {
  const input = document.getElementById('edTagNew');
  if (!input) return;
  const v = store.normTag(input.value);
  if (!v) return;
  if (editing.tags.indexOf(v) < 0) editing.tags.push(v);
  input.value = '';
  const row = document.getElementById('edTags');
  if (!row.querySelector(`[data-tag="${cssEsc(v)}"]`)) {
    const b = document.createElement('button');
    b.className = 'pick pick--tag';
    b.type = 'button';
    b.dataset.action = 'pick-tag-edit';
    b.dataset.tag = v;
    b.setAttribute('aria-pressed', 'true');
    b.textContent = '#' + v;
    row.appendChild(b);
  } else {
    row.querySelector(`[data-tag="${cssEsc(v)}"]`).setAttribute('aria-pressed', 'true');
  }
}

function cssEsc(v) {
  return String(v).replace(/["\\]/g, '\\$&');
}

function readEditor() {
  const val = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  return store.normalize({
    id: editing.id || store.uid(),
    createdAt: editing.createdAt || store.nowIso(),
    title: val('edTitle'),
    category: editing.category,
    tags: editing.tags,
    youtubeUrl: val('edYt'),
    thumbnailUrl: editing.photo || val('edThumbUrl'),
    channel: val('edChannel'),
    cookTime: val('edCook'),
    rating: editing.rating,
    summary: val('edSummary'),
    ingredients: val('edIng'),
    steps: val('edSteps'),
    tips: val('edTips'),
  });
}

function closeEditor() {
  editing = null;
  overlayRoot.innerHTML = '';
  document.body.style.overflow = '';
}

async function saveEditor() {
  const r = readEditor();
  if (!r) { toast('제목이나 유튜브 주소를 넣어 주세요'); return; }
  const isNew = !state.list.some((x) => x.id === r.id);
  state.list = store.upsert(state.list, r);
  const stored = store.saveAll(state.list);
  const saved = state.list.find((x) => x.id === r.id);
  closeEditor();
  state.screen = { name: 'detail', id: r.id };
  render();
  if (!stored) toast('저장 공간이 부족해요. 사진 수를 줄이거나 백업 후 정리해 주세요', 3800);
  else toast(isNew ? '레시피를 담았어요' : '수정했어요');
  if (state.sheetUrl && saved) {
    sheet.pushRows(state.sheetUrl, [saved]).catch(() => {});
  }
}

/* ── 사진 줄이기 ───────────────────────────────────── */

function resizeImage(file, maxW = 800, maxH = 800, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('사진을 읽지 못했어요'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('사진을 열지 못했어요'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        const scale = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/jpeg', quality);
        if (out.length > 380000) out = canvas.toDataURL('image/jpeg', 0.55);
        resolve(out);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/* ── 시트 연결 ─────────────────────────────────────── */

async function connectSheet(url, opts = {}) {
  if (!sheet.setSheetUrl(url)) { toast('주소를 확인해 주세요'); return false; }
  state.sheetUrl = url;
  state.sheetState = 'syncing';
  try {
    const { rows, count } = await sheet.pullSheet(url);
    const merged = store.merge(state.list, rows);
    state.list = merged.list;
    store.saveAll(state.list);

    // 이 기기에만 있던 레시피는 시트로 올려 둔다
    const remote = new Set(rows.map((r) => r.id));
    const localOnly = state.list.filter((r) => !remote.has(r.id));
    if (localOnly.length) sheet.pushRows(url, localOnly).catch(() => {});

    state.sheetState = 'on';
    state.sheetError = '';
    if (state.screen.name === 'detail') renderDetail(); else renderFeed();
    renderSyncState();
    if (!opts.silent) {
      toast(merged.added
        ? `시트에서 ${merged.added}개를 새로 담았어요`
        : `시트와 연결됐어요 · ${count}개`, 2800);
    }
    return true;
  } catch (err) {
    state.sheetState = 'error';
    state.sheetError = String((err && err.message) || err || '연결 실패');
    renderSyncState();
    if (!opts.silent) toast('시트에 연결하지 못했어요. 주소를 확인해 주세요', 3200);
    return false;
  }
}

function disconnectSheet() {
  sheet.clearSheetUrl();
  state.sheetUrl = null;
  state.sheetState = 'off';
  state.sheetError = '';
  renderSyncState();
  toast('이 기기만 따로 쓰도록 연결을 끊었어요');
}

async function copyLink() {
  if (!state.sheetUrl) { toast('먼저 시트를 연결해 주세요'); return; }
  const link = sheet.buildSheetLink(state.sheetUrl);
  const ok = await copyText(link);
  toast(ok ? '링크를 복사했어요 · 다른 기기에서 열면 자동으로 연결돼요' : '복사하지 못했어요', 3000);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (e) { return false; }
}

/* ── 설정 시트 ─────────────────────────────────────── */

function openSettings() {
  const on = !!state.sheetUrl;
  const statusText = state.sheetState === 'error'
    ? '연결에 문제가 있어요'
    : on ? '연결됨 · 이 기기와 시트를 함께 써요' : '아직 연결하지 않았어요 (이 기기에만 저장 중)';
  const dotCls = state.sheetState === 'error' ? 'dot dot--err' : on ? 'dot dot--on' : 'dot';

  overlayRoot.innerHTML = `
  <div class="scrim" data-action="scrim-close">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="설정">
      <div class="sheet__grip"></div>
      <div class="sheet__title">설정</div>
      <div class="sheet__status"><span class="${dotCls}"></span>${esc(statusText)}</div>

      <div class="field">
        <label for="sheetUrlInput">내 비공개 시트 연결</label>
        <input class="input" id="sheetUrlInput" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(state.sheetUrl || '')}">
        <button class="btn btn--primary" type="button" data-action="connect" style="margin-top:2px">연결하고 불러오기</button>
        <small class="hint">Apps Script 웹 앱 주소를 넣으면 시트에서 바로 불러와요.<br>
        처음 연결이라면 Apps Script 편집기에서 <b>'제목 없는 프로젝트'</b>를 <b>'나의 레시피'</b>로 먼저 이름 바꿔 주세요.</small>
      </div>

      ${on ? `
        <button class="sheet__item" type="button" data-action="copy-link"><span class="ic">⧉</span><div><b>이 페이지 링크 복사</b><span class="sub">다른 기기에서 열면 자동으로 연결돼요</span></div></button>
        <button class="sheet__item" type="button" data-action="sync-now"><span class="ic">↻</span><div><b>지금 동기화</b><span class="sub">시트의 새 레시피를 받아와요</span></div></button>
        <button class="sheet__item" type="button" data-action="unlink"><span class="ic">−</span><div><b>연결 해제</b><span class="sub">이 기기만 따로 쓰기</span></div></button>
      ` : ''}

      <div class="pastelabel">백업</div>
      <button class="sheet__item" type="button" data-action="export"><span class="ic">↓</span><div><b>백업 내보내기</b><span class="sub">전체 레시피를 JSON 한 파일로</span></div></button>
      <button class="sheet__item" type="button" data-action="import"><span class="ic">↑</span><div><b>백업 파일로 복원</b><span class="sub">JSON 파일을 골라 합치기</span></div></button>
      <button class="sheet__item" type="button" data-action="paste"><span class="ic">✎</span><div><b>붙여넣기로 복원</b><span class="sub">백업 내용을 붙여넣어 되살리기</span></div></button>
      <button class="sheet__item sheet__item--danger" type="button" data-action="clear"><span class="ic">×</span><div><b>전체 삭제</b><span class="sub">이 기기의 레시피를 모두 지워요</span></div></button>

      <button class="sheet__cancel" type="button" data-action="close-overlay">닫기</button>
    </div>
  </div>`;

  /* 주소를 붙여넣으면 버튼을 누르지 않아도 바로 연결해 본다 */
  const urlInput = document.getElementById('sheetUrlInput');
  if (urlInput) {
    let auto = false;
    urlInput.addEventListener('paste', () => {
      setTimeout(async () => {
        if (auto) return;
        const v = urlInput.value.trim();
        if (!/^https:\/\//i.test(v)) return;
        auto = true;
        const done = await connectSheet(v);
        if (done) openSettings();
        auto = false;
      }, 120);
    });
  }
}

function openPasteRestore() {
  overlayRoot.innerHTML = `
  <div class="scrim" data-action="scrim-close">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="붙여넣기로 복원">
      <div class="sheet__grip"></div>
      <div class="sheet__title">붙여넣기로 복원</div>
      <p class="sheet__sub">백업 JSON 내용을 아래에 붙여넣고 복원을 누르세요. 지금 있는 레시피에 더해져요.</p>
      <textarea class="textarea" id="pasteBox" placeholder='{"app":"my-recipes", "recipes":[...]}' style="min-height:180px;font-size:13px"></textarea>
      <button class="btn btn--primary" type="button" data-action="paste-restore" style="margin-top:10px">복원</button>
      <button class="sheet__cancel" type="button" data-action="close-overlay">닫기</button>
    </div>
  </div>`;
}

function applyBackupText(text, sourceLabel) {
  const parsed = store.parseBackup(text);
  if (parsed.error) { toast(parsed.error); return false; }
  const merged = store.merge(state.list, parsed.recipes);
  if (!merged.added && !merged.updated) { toast('이미 있는 레시피예요'); return false; }
  state.list = merged.list;
  store.saveAll(state.list);
  closeOverlay();
  render();
  toast(`${sourceLabel}에서 ${merged.added}개를 더했어요` + (merged.updated ? ` · ${merged.updated}개 갱신` : ''), 3000);
  return true;
}

function closeOverlay() {
  if (editing) return;         // 편집기는 따로 닫는다
  overlayRoot.innerHTML = '';
  document.body.style.overflow = '';
}

function exportBackup() {
  const data = store.buildBackup(state.list);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  a.href = url;
  a.download = `나의레시피_백업_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('백업 파일을 내려받았어요', 2600);
}

/* ── 확인 대화상자 ─────────────────────────────────── */

function confirmBox({ title, text, ok = '삭제', danger = true }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'scrim';
    wrap.style.alignItems = 'center';
    wrap.innerHTML = `
      <div class="sheet" style="border-radius:22px;max-width:360px;margin:0 18px;padding-bottom:16px" role="alertdialog" aria-modal="true">
        <div class="sheet__title" style="padding-top:10px">${esc(title)}</div>
        <p class="sheet__sub">${esc(text)}</p>
        <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" type="button" data-ok="1" style="width:100%;margin-bottom:8px">${esc(ok)}</button>
        <button class="sheet__cancel" type="button" data-no="1">취소</button>
      </div>`;
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-no]')) done(false);
      else if (e.target.closest('[data-ok]')) done(true);
    });
    document.body.appendChild(wrap);
  });
}

/* ── 사건 처리 ─────────────────────────────────────── */

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;

  if (a === 'scrim-close') {
    if (e.target !== el) return;      // 시트 안쪽 클릭은 무시
    if (!editing) { overlayRoot.innerHTML = ''; document.body.style.overflow = ''; }
    return;
  }

  // 카드 안의 유튜브 링크는 그대로 새 창으로
  if (e.target.closest('a[href]') && a === 'open') return;

  switch (a) {
    case 'open': {
      if (e.target.closest('a[href]')) return;
      state.feedScroll = window.scrollY;
      state.screen = { name: 'detail', id: el.dataset.id };
      render();
      break;
    }
    case 'back': {
      state.screen = { name: 'feed' };
      render();
      window.scrollTo({ top: state.feedScroll || 0 });
      break;
    }
    case 'add':
      if (state.screen.name === 'feed') state.feedScroll = window.scrollY;
      openEditor(null);
      break;
    case 'edit': {
      const r = state.list.find((x) => x.id === el.dataset.id);
      if (r) openEditor(r);
      break;
    }
    case 'delete': {
      const id = el.dataset.id;
      const r = state.list.find((x) => x.id === id);
      if (!r) break;
      const yes = await confirmBox({ title: '이 레시피를 지울까요?', text: `"${r.title}" 은(는) 이 기기와 연결된 시트에서 모두 빠져요.`, ok: '삭제' });
      if (!yes) break;
      state.list = store.removeById(state.list, id);
      store.saveAll(state.list);
      state.screen = { name: 'feed' };
      render();
      toast('지웠어요');
      /* 시트에는 '지움' 표시로 남겨, 다른 기기에서 다시 살아나지 않게 한다 */
      const tomb = state.list.find((x) => x.id === id);
      if (state.sheetUrl && tomb) sheet.pushRows(state.sheetUrl, [tomb]).catch(() => {});
      break;
    }
    case 'reset-checks': {
      const id = state.screen.id;
      store.clearChecks(id);
      viewEl.querySelectorAll(`input[type=checkbox][data-kind="${el.dataset.kind}"]`).forEach((c) => { c.checked = false; });
      toast('체크를 풀었어요', 1400);
      break;
    }
    case 'clear-q':
      state.query = '';
      renderFeed();
      document.getElementById('q') && document.getElementById('q').focus();
      break;
    case 'reset-filter':
      state.query = ''; state.category = '전체'; state.channel = '전체'; state.tags = []; state.sort = 'new';
      renderFeed();
      break;
    case 'pick-cat':
      state.category = el.dataset.cat;
      viewEl.querySelectorAll('[data-action="pick-cat"]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.cat === state.category));
      });
      renderList();
      break;
    case 'pick-channel':
      state.channel = el.dataset.channel;
      viewEl.querySelectorAll('[data-action="pick-channel"]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.channel === state.channel));
      });
      renderList();
      break;
    case 'pick-tag': {
      const t = el.dataset.tag;
      const i = state.tags.indexOf(t);
      if (i >= 0) state.tags.splice(i, 1); else state.tags.push(t);
      el.setAttribute('aria-pressed', String(i < 0));
      renderList();
      break;
    }
    case 'settings':
      openSettings();
      break;
    case 'close-overlay':
      closeOverlay();
      break;
    case 'connect': {
      const input = document.getElementById('sheetUrlInput');
      const url = sheet.normalizeSheetUrl(input.value) || (input.value.trim().startsWith('https://') ? input.value.trim() : null);
      if (!url) { toast('https:// 로 시작하는 웹 앱 주소를 넣어 주세요'); break; }
      const ok = await connectSheet(url);
      if (ok) openSettings();
      break;
    }
    case 'copy-link':
      await copyLink();
      break;
    case 'sync-now': {
      if (!state.sheetUrl) { toast('먼저 시트를 연결해 주세요'); break; }
      toast('불러오는 중…', 1200);
      await connectSheet(state.sheetUrl, { silent: true });
      if (state.sheetState === 'on') toast('시트와 맞췄어요');
      break;
    }
    case 'unlink': {
      const yes = await confirmBox({ title: '연결을 끊을까요?', text: '이 기기의 레시피는 그대로 남고, 시트와만 끊겨요.', ok: '연결 해제', danger: false });
      if (!yes) break;
      disconnectSheet();
      openSettings();
      break;
    }
    case 'export':
      exportBackup();
      break;
    case 'import':
      jsonInput.value = '';
      jsonInput.click();
      break;
    case 'paste':
      openPasteRestore();
      break;
    case 'paste-restore': {
      const box = document.getElementById('pasteBox');
      if (box) applyBackupText(box.value, '붙여넣은 내용');
      break;
    }
    case 'clear': {
      const yes = await confirmBox({ title: '이 기기의 레시피를 모두 지울까요?', text: '시트에 있는 레시피는 지워지지 않아요. 연결되어 있으면 다시 불러올 수 있어요.', ok: '모두 지우기' });
      if (!yes) break;
      state.list = [];
      store.saveAll([]);
      closeOverlay();
      state.screen = { name: 'feed' };
      render();
      toast('이 기기의 레시피를 비웠어요');
      break;
    }

    /* 편집기 */
    case 'editor-cancel':
      closeEditor();
      if (state.screen.name === 'detail') renderDetail(); else renderFeed();
      break;
    case 'editor-save':
      await saveEditor();
      break;
    case 'pick-photo':
      photoInput.click();
      break;
    case 'pick-cat-edit':
      editing.category = el.dataset.cat;
      document.querySelectorAll('[data-action="pick-cat-edit"]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.cat === editing.category));
      });
      break;
    case 'pick-tag-edit': {
      const t = el.dataset.tag;
      const i = editing.tags.indexOf(t);
      if (i >= 0) editing.tags.splice(i, 1); else editing.tags.push(t);
      el.setAttribute('aria-pressed', String(i < 0));
      break;
    }
    case 'add-tag':
      addTagFromInput();
      break;
    case 'pick-rate': {
      const n = Number(el.dataset.rate);
      editing.rating = editing.rating === n ? 0 : n;
      document.querySelectorAll('[data-action="pick-rate"]').forEach((b) => {
        b.setAttribute('aria-pressed', String(Number(b.dataset.rate) <= editing.rating));
      });
      const lab = document.getElementById('edRateLabel');
      if (lab) lab.textContent = editing.rating ? editing.rating + '점' : '아직';
      break;
    }
  }
});

/* 검색 · 정렬 */
viewEl.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    state.query = e.target.value;
    renderList();
    const clearBtn = document.querySelector('.search__clear');
    if (state.query && !clearBtn) {
      const b = document.createElement('button');
      b.className = 'search__clear';
      b.type = 'button';
      b.dataset.action = 'clear-q';
      b.setAttribute('aria-label', '검색어 지우기');
      b.textContent = '✕';
      document.querySelector('.search').appendChild(b);
    } else if (!state.query && clearBtn) {
      clearBtn.remove();
    }
  }
});

viewEl.addEventListener('change', (e) => {
  if (e.target.id === 'sortFilter') {
    state.sort = e.target.value;
    renderList();
    return;
  }
  const cb = e.target.closest('input[type=checkbox][data-kind]');
  if (cb && state.screen.name === 'detail') {
    store.setCheck(state.screen.id, cb.dataset.kind, Number(cb.dataset.index), cb.checked);
  }
});

/* 키보드: 카드에서 Enter */
viewEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const card = e.target.closest('.card[data-action="open"]');
  if (card) { e.preventDefault(); card.click(); }
});

/* 사진 파일 */
photoInput.addEventListener('change', async () => {
  const f = photoInput.files && photoInput.files[0];
  photoInput.value = '';
  if (!f || !editing) return;
  try {
    const dataUrl = await resizeImage(f);
    editing.photo = dataUrl;
    editing.photoOwn = true;
    const urlEl = document.getElementById('edThumbUrl');
    if (urlEl) urlEl.value = '';
    setThumbPreview(dataUrl);
    toast('사진을 넣었어요', 1400);
  } catch (err) {
    toast('사진을 넣지 못했어요');
  }
});

/* 백업 파일 */
jsonInput.addEventListener('change', () => {
  const f = jsonInput.files && jsonInput.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    try { applyBackupText(String(reader.result), '백업 파일'); }
    catch (e) { toast('파일을 읽지 못했어요'); }
  };
  reader.readAsText(f);
});

/* ── 자동 동기화 ─────────────────────────────────────
   앱을 열어 둔 채로 피클·다른 폰이 시트에 넣은 레시피가 보이지 않던 문제를 고친다.
   화면으로 돌아올 때(visibilitychange·focus)와 5분마다 조용히 시트를 확인한다. */

const AUTO_SYNC_EVERY = 5 * 60 * 1000;   // 앱을 계속 보고 있을 때 확인 간격
const AUTO_SYNC_MIN_GAP = 20 * 1000;     // 화면 복귀가 잦아도 20초에 한 번만
let lastAutoSyncAt = 0;
let autoSyncing = false;

async function autoSyncSheet(reason) {
  if (!state.sheetUrl || autoSyncing || document.hidden) return false;
  if (document.querySelector('#overlayRoot .scrim')) return false;   // 편집·설정 창을 쓰는 중에는 건드리지 않는다
  if (state.screen.name === 'editor') return false;
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return false;   // 입력 중에는 화면을 다시 그리지 않는다
  if (Date.now() - lastAutoSyncAt < AUTO_SYNC_MIN_GAP) return false;
  autoSyncing = true;
  lastAutoSyncAt = Date.now();
  const before = state.list.length;
  try {
    const ok = await connectSheet(state.sheetUrl, { silent: true });
    if (ok) {
      const added = state.list.filter((r) => !r.deleted).length - before;
      if (added > 0) toast(`시트에서 레시피 ${added}개를 새로 담았어요`, 2600);
    }
  } finally {
    autoSyncing = false;
  }
  return true;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') autoSyncSheet('visible');
});
window.addEventListener('focus', () => autoSyncSheet('focus'));
setInterval(() => { if (!document.hidden) autoSyncSheet('timer'); }, AUTO_SYNC_EVERY);

/* ── 시작 ──────────────────────────────────────────── */

(function boot() {
  // 1) 링크(#s=)로 들어왔으면 즉시 저장하고 불러온다
  const fromHash = sheet.captureFromLocation();
  if (fromHash) state.sheetUrl = fromHash;

  render();

  if (state.sheetUrl) {
    lastAutoSyncAt = Date.now();
    connectSheet(state.sheetUrl, { silent: true });
  }

  // 2) 서비스 워커 (설치형 앱)
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
