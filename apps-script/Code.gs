/**
 * 나의 레시피 — 비공개 구글 시트 백엔드 (Google Apps Script)
 * ──────────────────────────────────────────────────────────
 * 이 스크립트는 '레시피' 탭 한 곳만 읽고 씁니다. 다른 파일은 건드리지 않습니다.
 * 앱을 지우거나 기기를 바꿔도 여기 남아 있어서, 링크(#s=)로 다시 불러올 수 있습니다.
 *
 * [설치 순서]
 * 1. 프로젝트 이름을 '제목 없는 프로젝트'에서 '나의 레시피'로 먼저 변경하세요.
 *    (편집기 왼쪽 위 '제목 없는 프로젝트' 클릭 → 이름 입력 → 이름 바꾸기)
 *    계정 연결 목록에서 어느 프로젝트인지 구분되지 않아 권한 관리가 어려워집니다.
 * 2. 이 시트에 붙은 스크립트로 열었다면 시트 ID는 비워 두어도 됩니다.
 *    다른 곳에서 열었다면 왼쪽 '프로젝트 설정' → 스크립트 속성에
 *    이름 SPREADSHEET_ID, 값 <시트 주소의 /d/ 와 /edit 사이 값> 을 저장하세요.
 * 3. 편집기에서 setup 함수를 한 번 실행해 '레시피' 탭과 머리글을 만듭니다.
 * 4. 오른쪽 위 [배포] → [새 배포] → 유형 '웹 앱'
 *      - 설명: 나의 레시피
 *      - 다음 사용자로 실행: 나
 *      - 액세스 권한: 모든 사용자
 *    → 나오는 웹 앱 주소(…/exec)를 앱의 설정 → '내 비공개 시트 연결'에 붙여넣고 [연결하고 불러오기].
 *      주소를 한 번 넣으면 이 기기에 저장되어 다음부터 자동으로 불러옵니다.
 *
 * [규칙]
 * - 웹 앱 주소는 열쇠와 같습니다. 공개 저장소·SNS·채팅방에 올리지 마세요.
 * - 저장하는 값은 레시피 내용뿐입니다. 이름·연락처·위치 정보는 담지 않습니다.
 * - 기록이 있는데 빈 목록이 오면 덮어쓰지 않습니다(빈 값 덮어쓰기 방지).
 * - 지운 레시피는 앱에서 deleted=TRUE 로 남겨, 다른 기기에서 다시 살아나지 않게 합니다.
 */

/* ── 설정 ─────────────────────────────────────────────── */
var SPREADSHEET_ID = '';          // 이 시트에 붙은 스크립트면 비워 두어도 됩니다.
var SHEET_NAME = '레시피';
var BACKUP_SHEET = '백업';
var TZ = 'Asia/Seoul';
var HEADERS = [
  'id', 'createdAt', 'updatedAt', 'title', 'category', 'tags',
  'youtubeUrl', 'thumbnailUrl', 'channel', 'cookTime', 'rating',
  'summary', 'ingredientsJson', 'stepsJson', 'tips', 'deleted'
];
var APP = 'my-recipes';
var VERSION = 1;

/* ── 진입점 ───────────────────────────────────────────── */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var callback = p.callback || '';
  var action = String(p.action || 'ping');
  try {
    if (action === 'ping') return json_(ping_(), callback);
    if (action === 'load') return json_(load_(), callback);
    if (action === 'upsert' || action === 'merge') {
      return json_(upsert_(rowsFrom_(p.rows), action === 'merge', isTrue_(p.forceEmpty)), callback);
    }
    if (action === 'delete') return json_(remove_(p.id), callback);
    return json_({ ok: false, error: '알 수 없는 action: ' + action }, callback);
  } catch (err) {
    return json_({ ok: false, error: errString_(err) }, callback);
  }
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
  } catch (err) {
    body = {};
  }
  if (typeof body !== 'object' || body === null) body = {};
  for (var k in p) {
    if (Object.prototype.hasOwnProperty.call(p, k) && !(k in body)) body[k] = p[k];
  }

  var callback = p.callback || body.callback || '';
  var action = String(body.action || (body.rows ? 'upsert' : (body.id ? 'delete' : 'ping')));
  try {
    if (action === 'ping') return json_(ping_(), callback);
    if (action === 'load') return json_(load_(), callback);
    if (action === 'upsert' || action === 'merge') {
      return json_(upsert_(rowsFrom_(body.rows, body.row), action === 'merge', isTrue_(body.forceEmpty)), callback);
    }
    if (action === 'delete') return json_(remove_(body.id), callback);
    return json_({ ok: false, error: '알 수 없는 action: ' + action }, callback);
  } catch (err) {
    return json_({ ok: false, error: errString_(err) }, callback);
  }
}

function json_(obj, callback) {
  var text = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + text + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

/* ── 읽기 ─────────────────────────────────────────────── */

function ping_() {
  var rows = [];
  var err = '';
  try { rows = readRows_(); } catch (e) { err = errString_(e); }
  return {
    ok: !err,
    app: APP,
    version: VERSION,
    time: nowStr_(),
    sheet: SHEET_NAME,
    count: rows.length,
    error: err || undefined
  };
}

function load_() {
  var rows = readRows_();
  return {
    ok: true,
    app: APP,
    count: rows.length,
    updatedAt: nowStr_(),
    rows: rows
  };
}

/* ── 저장 (한 건씩 더하거나 고침) ─────────────────────── */

/** upsert: 들어온 행을 id 로 찾아 고치거나 새로 넣는다.
 *  merge: 같으면 updatedAt 이 더 최근일 때만 고친다(다른 기기의 옛 값이 덮지 않게).
 *  어느 쪽도 시트의 다른 행을 지우지 않는다. */
function upsert_(rows, onlyNewer, forceEmpty) {
  if (!rows || !rows.length) {
    /* 빈 목록으로는 아무것도 지우지 않는다 */
    return { ok: true, mode: 'noop', count: Math.max(0, lastRowCount_()), note: '빈 목록이라 바꾸지 않았습니다.' };
  }
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { /* 잠금을 못 잡아도 아래에서 한 줄씩 처리 */ }
  try {
    var sh = sheet_();
    maybeBackup_(sh);
    var last = sh.getLastRow();
    var index = {};
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) index[String(ids[i][0])] = i + 2;
    }
    var appended = 0, updated = 0, skipped = 0;
    for (var j = 0; j < rows.length; j++) {
      var clean = normalize_(rows[j]);
      if (!clean) { skipped += 1; continue; }
      var at = index[clean.id];
      if (at) {
        if (onlyNewer) {
          var cur = String(sh.getRange(at, 3, 1, 1).getValue() || '');
          if (cur && clean.updatedAt <= cur) { skipped += 1; continue; }
        }
        sh.getRange(at, 1, 1, HEADERS.length).setValues([rowValues_(clean)]);
        updated += 1;
      } else {
        var next = sh.getLastRow() + 1;
        sh.getRange(next, 1, 1, HEADERS.length).setValues([rowValues_(clean)]);
        index[clean.id] = next;
        appended += 1;
      }
    }
    return {
      ok: true,
      appended: appended,
      updated: updated,
      skipped: skipped,
      count: Math.max(0, sh.getLastRow() - 1),
      savedAt: nowStr_()
    };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function remove_(id) {
  var key = String(id || '');
  if (!key) return { ok: false, error: 'id 가 없습니다.' };
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) {}
  try {
    var sh = sheet_();
    var last = sh.getLastRow();
    if (last >= 2) {
      var ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === key) {
          sh.deleteRow(i + 2);
          return { ok: true, deleted: key, count: Math.max(0, sh.getLastRow() - 1), savedAt: nowStr_() };
        }
      }
    }
    return { ok: true, deleted: null, count: Math.max(0, sh.getLastRow() - 1), savedAt: nowStr_() };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/* ── 시트 ─────────────────────────────────────────────── */

function ss_() {
  var id = SPREADSHEET_ID || '';
  if (!id) {
    try { id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || ''; } catch (e) { id = ''; }
  }
  if (id) return SpreadsheetApp.openById(id);
  var active = null;
  try { active = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { active = null; }
  if (active) return active;
  throw new Error('SPREADSHEET_ID 를 확인해 주세요. (이 시트에 붙은 스크립트가 아니면 시트 주소의 /d/<ID>/ 값을 넣어야 합니다.)');
}

function sheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  ensureHeader_(sh);
  return sh;
}

function lastRowCount_() {
  try { return Math.max(0, sheet_().getLastRow() - 1); } catch (e) { return 0; }
}

function ensureHeader_(sh) {
  var first = [];
  if (sh.getLastRow() >= 1) {
    first = sh.getRange(1, 1, 1, HEADERS.length).getValues()[0]
      .map(function (v) { return String(v || '').trim(); });
  }
  var same = first.length === HEADERS.length && first.every(function (v, i) { return v === HEADERS[i]; });
  if (!same) sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#E8F1FF');
  sh.setFrozenRows(1);
  /* 글자 그대로 보관할 열: id·시각·JSON */
  ['A', 'B', 'C', 'M', 'N'].forEach(function (col) {
    sh.getRange(col + '2:' + col).setNumberFormat('@');
  });
}

function readRows_(sh) {
  sh = sh || sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var raw = {
      id: row[0], createdAt: row[1], updatedAt: row[2], title: row[3], category: row[4],
      tags: row[5], youtubeUrl: row[6], thumbnailUrl: row[7], channel: row[8],
      cookTime: row[9], rating: row[10], summary: row[11],
      ingredientsJson: row[12], stepsJson: row[13], tips: row[14], deleted: row[15]
    };
    var clean = normalize_(raw, i + 2);
    if (clean) out.push(clean);
  }
  return out;
}

function rowValues_(r) {
  return [r.id, r.createdAt, r.updatedAt, r.title, r.category, r.tags, r.youtubeUrl,
    r.thumbnailUrl, r.channel, r.cookTime, r.rating, r.summary,
    r.ingredientsJson, r.stepsJson, r.tips, r.deleted];
}

/* ── 값 다듬기 ────────────────────────────────────────── */

function normalize_(r, rowNo) {
  if (!r || typeof r !== 'object') return null;
  var id = String(r.id == null ? '' : r.id).trim();
  if (!id) return null;
  var title = String(r.title == null ? '' : r.title).trim().slice(0, 120);
  var yt = String(r.youtubeUrl == null ? '' : r.youtubeUrl).trim().slice(0, 500);
  if (!title && !yt) title = rowNo ? '(제목 없음 ' + rowNo + '행)' : '(제목 없음)';
  return {
    id: id,
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || nowStr_()),
    title: title,
    category: String(r.category == null ? '기타' : r.category).slice(0, 20) || '기타',
    tags: tagString_(r.tags),
    youtubeUrl: yt,
    thumbnailUrl: thumb_(r.thumbnailUrl),
    channel: String(r.channel == null ? '' : r.channel).slice(0, 60),
    cookTime: clampInt_(r.cookTime, 0, 1440),
    rating: clampInt_(r.rating, 0, 5),
    summary: String(r.summary == null ? '' : r.summary).slice(0, 240),
    ingredientsJson: jsonList_(r.ingredientsJson != null ? r.ingredientsJson : r.ingredients),
    stepsJson: jsonList_(r.stepsJson != null ? r.stepsJson : r.steps),
    tips: String(r.tips == null ? '' : r.tips).slice(0, 3000),
    deleted: isTrue_(r.deleted)
  };
}

function tagString_(v) {
  var arr = [];
  if (Array.isArray(v)) arr = v;
  else arr = String(v == null ? '' : v).split(',');
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var t = String(arr[i] == null ? '' : arr[i]).replace(/[#\s]+/g, ' ').trim().replace(/^#/, '').slice(0, 16);
    if (t && out.indexOf(t) < 0) out.push(t);
  }
  return out.join(',');
}

function jsonList_(v) {
  var arr = [];
  if (Array.isArray(v)) arr = v;
  else {
    var s = String(v == null ? '' : v);
    if (!s) return '[]';
    try {
      var parsed = JSON.parse(s);
      arr = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      arr = s.split('\n');
    }
  }
  var out = [];
  for (var i = 0; i < arr.length && out.length < 80; i++) {
    var t = String(arr[i] == null ? '' : arr[i]).trim();
    if (t) out.push(t.slice(0, 400));
  }
  return JSON.stringify(out);
}

function thumb_(v) {
  var s = String(v == null ? '' : v).trim();
  /* 사진을 data: 로 넣은 경우 칸 한도를 넘지 않게 자른다 (원본은 앱을 만든 기기에 남아 있다) */
  if (/^data:/i.test(s) && s.length > 45000) return '';
  return s.slice(0, 500);
}

function clampInt_(v, min, max) {
  var n = Math.round(Number(v));
  if (!isFinite(n)) n = min;
  return Math.max(min, Math.min(max, n));
}

function rowsFrom_(rows, single) {
  var list = rows;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (e) { list = null; }
  }
  if (list && !Array.isArray(list) && typeof list === 'object') list = [list];
  if ((!list || !list.length) && single) {
    if (typeof single === 'string') { try { single = JSON.parse(single); } catch (e) { single = null; } }
    list = single ? [single] : [];
  }
  return Array.isArray(list) ? list : [];
}

function isTrue_(v) {
  if (v === true || v === 1) return true;
  var s = String(v == null ? '' : v).toLowerCase();
  return s === 'true' || s === '1' || s === 'y' || s === 'yes';
}

function errString_(err) {
  return String((err && err.message) || err || '알 수 없는 오류');
}

function nowStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

/* ── 백업 (하루 1회, 최근 20개) ──────────────────────── */

/** 하루에 한 번만, 바꾸기 전 내용을 '백업' 탭에 남긴다. */
function maybeBackup_(sh) {
  try {
    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    if (props.getProperty('lastBackup') === today) return;
    var prev = readRows_(sh);
    if (!prev.length) { props.setProperty('lastBackup', today); return; }
    backup_(prev);
    props.setProperty('lastBackup', today);
  } catch (e) {
    /* 백업 실패가 저장을 막지 않게 */
  }
}

function backup_(prevRows) {
  try {
    if (!prevRows || !prevRows.length) return;
    var ss = ss_();
    var sh = ss.getSheetByName(BACKUP_SHEET);
    if (!sh) {
      sh = ss.insertSheet(BACKUP_SHEET);
      sh.getRange(1, 1, 1, 3).setValues([['시각', '건수', 'JSON']])
        .setFontWeight('bold').setBackground('#F1F3F5');
      sh.setFrozenRows(1);
    }
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var last = sh.getLastRow();
    var json = JSON.stringify(prevRows);
    if (last >= 2) {
      var lastTime = String(sh.getRange(last, 1, 1, 1).getValue() || '');
      if (lastTime.indexOf(today) === 0) {
        sh.getRange(last, 2, 1, 2).setValues([[prevRows.length, json]]);
        return;
      }
    }
    sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[nowStr_(), prevRows.length, json]]);
    var rows = sh.getLastRow();
    if (rows > 21) sh.deleteRows(2, rows - 21);
  } catch (e) {
    /* 백업 실패가 저장을 막지 않게 */
  }
}

/* ── 처음 한 번 실행: 탭·머리글 준비 ──────────────────── */

function setup() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    var sheets = ss.getSheets();
    var first = sheets.length ? sheets[0] : null;
    if (first && first.getLastRow() === 0 && /^(Sheet1|시트1|Sheet 1)$/.test(first.getName())) {
      first.setName(SHEET_NAME);
      sh = first;
    } else {
      sh = ss.insertSheet(SHEET_NAME);
    }
  }
  ensureHeader_(sh);
  var widths = [150, 150, 150, 220, 90, 160, 220, 220, 120, 70, 60, 240, 260, 260, 260, 70];
  for (var i = 0; i < widths.length; i++) sh.setColumnWidth(i + 1, widths[i]);
  return {
    ok: true,
    sheet: sh.getName(),
    headers: HEADERS,
    rows: Math.max(0, sh.getLastRow() - 1),
    time: nowStr_()
  };
}
