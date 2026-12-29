// Barry's LyricTube 全站設定檔
export const SITE_CONFIG = {
  siteName: "Barry's LyricTube",
  siteSubtitle: '英文歌曲期末聽力練習平台',
  teacherPasscode: '0611',
  // 本地預覽歌曲儲存在 localStorage 的 key
  localSongsKey: 'barry_lyrictube_local_songs_v1',
  // 字典查詢快取 key
  dictCacheKey: 'barry_lyrictube_dict_cache_v1',
  // 教師工作台登入狀態 key (sessionStorage)
  teacherAuthKey: 'barry_lyrictube_teacher_auth_v1',
  // 自訂與編輯後的分類清單 key (localStorage)
  categoriesKey: 'barry_lyrictube_categories_v1',
  // 選用：若部署至 Vercel，會自動呼叫同網域的 /api/youtube-captions
  youtubeCaptionsApi: './api/youtube-captions',
  categories: [
    { id: 'all', label: '全部歌曲' },
    { id: 'exam', label: '期末英聽必考' },
    { id: 'holiday', label: '節慶歌曲' },
    { id: 'pop', label: '流行抒情' },
    { id: 'other', label: '其他曲目' }
  ]
};

export function getDefaultSelectableCategories() {
  return SITE_CONFIG.categories
    .filter((c) => c.id !== 'all')
    .map((c) => ({ id: c.id, label: c.label }));
}

export function getLocalCategories() {
  try {
    const raw = localStorage.getItem(SITE_CONFIG.categoriesKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((c) => c && typeof c.id === 'string' && c.id && c.id !== 'all' && typeof c.label === 'string' && c.label.trim())
      .map((c) => ({ id: c.id.trim(), label: c.label.trim() }));
  } catch {
    return null;
  }
}

export function saveLocalCategories(categories) {
  const clean = (Array.isArray(categories) ? categories : [])
    .filter((c) => c && c.id && c.id !== 'all' && c.label && c.label.trim())
    .map((c) => ({ id: String(c.id).trim(), label: String(c.label).trim() }));
  localStorage.setItem(SITE_CONFIG.categoriesKey, JSON.stringify(clean));
  return clean;
}

// 取得可選分類清單（優先使用本機最新編輯，其次 catalog.json，最後預設清單）
export function resolveSelectableCategories(remoteCategories = null) {
  const local = getLocalCategories();
  const remote = Array.isArray(remoteCategories)
    ? remoteCategories
        .filter((c) => c && c.id && c.id !== 'all' && c.label && c.label.trim())
        .map((c) => ({ id: String(c.id).trim(), label: String(c.label).trim() }))
    : null;

  if (local && local.length) {
    return local;
  }
  if (remote && remote.length) {
    return remote;
  }
  return getDefaultSelectableCategories();
}

// 取得歌曲的分類 ID 陣列（相容舊版單一 category 字串與新版 categories 陣列）
export function normalizeSongCategories(song) {
  if (Array.isArray(song?.categories)) {
    return [...new Set(song.categories.map((c) => String(c || '').trim()).filter((c) => c && c !== 'all'))];
  }
  if (typeof song?.category === 'string' && song.category.trim() && song.category.trim() !== 'all') {
    return [song.category.trim()];
  }
  return ['exam'];
}

// 將分類 ID 陣列轉成顯示標籤陣列
export function getCategoryLabels(categories, availableCategories = null) {
  const list = Array.isArray(availableCategories) && availableCategories.length
    ? availableCategories
    : resolveSelectableCategories();
  const labelMap = new Map(list.map((c) => [c.id, c.label]));
  return (Array.isArray(categories) ? categories : [])
    .map((id) => labelMap.get(id) || id)
    .filter(Boolean);
}

// 從 localStorage 讀取老師暫存的本機歌曲（方便未匯出前即時預覽）
export function getLocalSongs() {
  try {
    const raw = localStorage.getItem(SITE_CONFIG.localSongsKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalSong(song) {
  const map = getLocalSongs();
  map[song.id] = song;
  localStorage.setItem(SITE_CONFIG.localSongsKey, JSON.stringify(map));
}

export function deleteLocalSong(songId) {
  const map = getLocalSongs();
  delete map[songId];
  localStorage.setItem(SITE_CONFIG.localSongsKey, JSON.stringify(map));
}

// 取得單曲完整網址（適用於 QR Code 與分享）
export function getSongPageUrl(songId) {
  const url = new URL('./song.html', window.location.href);
  url.searchParams.set('id', songId);
  return url.toString();
}

// 解析 YouTube 網址或 ID
export function extractYouTubeId(input) {
  if (!input) return '';
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace('/', '').slice(0, 11);
    }
    if (u.searchParams.get('v')) {
      return u.searchParams.get('v').slice(0, 11);
    }
    const embedMatch = u.pathname.match(/\/(embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
    if (embedMatch) return embedMatch[2];
  } catch {
    const fallback = trimmed.match(/([a-zA-Z0-9_-]{11})/);
    if (fallback) return fallback[1];
  }
  return '';
}

// 格式化秒數為 mm:ss
export function formatTime(seconds) {
  if (typeof seconds !== 'number' || Number.isNaN(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 格式化秒數為 mm:ss.xx
export function formatTimePrecise(seconds) {
  if (typeof seconds !== 'number' || Number.isNaN(seconds) || seconds < 0) return '00:00.00';
  const m = Math.floor(seconds / 60);
  const s = (seconds % 60).toFixed(2).padStart(5, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

// HTML 跳脫
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
