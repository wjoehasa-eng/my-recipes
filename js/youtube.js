/* 유튜브 주소 해석 — watch?v=, youtu.be/, shorts/, embed/, live/ 모두 받는다. */

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** 주소에서 영상 ID 를 뽑는다. 못 찾으면 ''. */
export function parseYouTubeId(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (ID_RE.test(raw)) return raw;

  let url;
  try {
    url = new URL(raw.match(/^https?:\/\//i) ? raw : 'https://' + raw);
  } catch (e) {
    return '';
  }
  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
  const path = url.pathname.replace(/\/+$/, '');

  if (host === 'youtu.be') {
    const id = path.split('/')[1] || '';
    return ID_RE.test(id) ? id : '';
  }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && ID_RE.test(v)) return v;
    const m = path.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
  }
  // 다른 주소에 섞여 있는 경우까지 마지막으로 한 번 더
  const soft = raw.match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  return soft ? soft[1] : '';
}

export function watchUrl(id) {
  return id ? 'https://www.youtube.com/watch?v=' + id : '';
}

export function thumbUrl(id) {
  return id ? 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg' : '';
}

/** oEmbed 로 영상 제목·채널명을 가져온다. 실패하면 null (앱은 그대로 쓸 수 있다). */
export async function fetchOEmbed(id, timeoutMs = 7000) {
  if (!id) return null;
  const target = 'https://www.youtube.com/oembed?url=' +
    encodeURIComponent('https://www.youtube.com/watch?v=' + id) + '&format=json';
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, timeoutMs);
  try {
    const res = await fetch(target, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: String(data.title || '').slice(0, 120),
      channel: String(data.author_name || '').slice(0, 60),
      thumbnail: String(data.thumbnail_url || ''),
    };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 붙여넣은 주소가 유튜브면 { id, watch, thumb }, 아니면 null */
export function parseYouTube(input) {
  const id = parseYouTubeId(input);
  if (!id) return null;
  return { id, watch: watchUrl(id), thumb: thumbUrl(id) };
}
