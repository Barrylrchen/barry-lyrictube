import {
  SITE_CONFIG,
  getLocalSongs,
  deleteLocalSong,
  getSongPageUrl,
  escapeHtml
} from './config.js';
import { openQrModal, showToast } from './qrcode-modal.js';

let allSongs = [];
let activeCategory = 'all';
let searchKeyword = '';

async function loadCatalog() {
  let remoteSongs = [];
  try {
    const res = await fetch('./songs/catalog.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      remoteSongs = Array.isArray(data.songs) ? data.songs : [];
    }
  } catch (err) {
    console.warn('讀取 songs/catalog.json 失敗:', err);
  }

  // 合併老師本機暫存預覽歌曲：若該首歌已經正式發布於 catalog.json，優先顯示正式版並自動清除舊暫存
  const localMap = getLocalSongs();
  const mergedMap = new Map();
  for (const s of remoteSongs) {
    mergedMap.set(s.id, { ...s, isLocal: false });
    if (localMap[s.id]) {
      deleteLocalSong(s.id);
    }
  }
  for (const [id, song] of Object.entries(localMap)) {
    if (mergedMap.has(id)) continue;
    mergedMap.set(id, {
      id: song.id,
      title: song.title,
      artist: song.artist,
      youtubeId: song.youtubeId,
      category: song.category || 'exam',
      categoryLabel:
        SITE_CONFIG.categories.find((c) => c.id === song.category)?.label || '期末英聽必考',
      vocabCount: Object.keys(song.vocab || {}).length,
      lineCount: (song.lyrics || []).length,
      isLocal: true
    });
  }

  allSongs = Array.from(mergedMap.values());
  renderSongs();
}

function renderCategories() {
  const wrap = document.getElementById('category-pills');
  wrap.innerHTML = SITE_CONFIG.categories
    .map(
      (cat) => `
      <button class="pill ${cat.id === activeCategory ? 'active' : ''}" data-cat="${cat.id}">
        ${escapeHtml(cat.label)}
      </button>
    `
    )
    .join('');

  wrap.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCategories();
      renderSongs();
    });
  });
}

function renderSongs() {
  const grid = document.getElementById('song-grid');
  const kw = searchKeyword.trim().toLowerCase();

  const filtered = allSongs.filter((s) => {
    const matchCat = activeCategory === 'all' || s.category === activeCategory;
    const matchKw =
      !kw ||
      (s.title || '').toLowerCase().includes(kw) ||
      (s.artist || '').toLowerCase().includes(kw);
    return matchCat && matchKw;
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-secondary);background:var(--bg-elevated);border-radius:var(--radius-lg);border:1px solid var(--border-subtle);">
        找不到符合條件的歌曲，請嘗試其他關鍵字或分類。
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered
    .map((song) => {
      const thumb = `https://img.youtube.com/vi/${encodeURIComponent(song.youtubeId)}/hqdefault.jpg`;
      const songUrl = `./song.html?id=${encodeURIComponent(song.id)}`;
      return `
        <article class="song-card">
          <a href="${songUrl}" class="song-thumb-wrap">
            <img class="song-thumb" src="${thumb}" alt="${escapeHtml(song.title)}" loading="lazy" />
            <div class="song-thumb-overlay">
              <span class="badge">${escapeHtml(song.categoryLabel || '精選曲目')}</span>
              ${song.isLocal ? '<span class="badge badge-green">本機預覽</span>' : ''}
            </div>
          </a>
          <div class="song-card-body">
            <div>
              <h2 class="song-card-title">${escapeHtml(song.title)}</h2>
              <p class="song-card-artist">${escapeHtml(song.artist)}</p>
            </div>
            <div class="song-card-meta">
              <span class="badge badge-amber">⭐ 重點字 ${song.vocabCount || 0} 個</span>
              <span class="badge">📝 雙語歌詞 ${song.lineCount || 0} 句</span>
            </div>
            <div class="song-card-actions">
              <a href="${songUrl}" class="btn btn-primary">▶ 開始練習</a>
              <button class="btn qr-trigger-btn" data-id="${escapeHtml(song.id)}" title="顯示並下載 QR Code">📱 QR Code</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.qr-trigger-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const song = allSongs.find((s) => s.id === btn.dataset.id);
      if (!song) return;
      openQrModal({
        title: song.title,
        artist: song.artist,
        slug: song.id,
        url: getSongPageUrl(song.id)
      });
    });
  });
}

function setupTeacherGate() {
  const btn = document.getElementById('teacher-entry-btn');
  const modal = document.getElementById('passcode-modal');
  const closeBtn = document.getElementById('passcode-close');
  const form = document.getElementById('passcode-form');
  const input = document.getElementById('passcode-input');
  const errorMsg = document.getElementById('passcode-error');

  const openTeacher = () => {
    if (sessionStorage.getItem(SITE_CONFIG.teacherAuthKey) === 'ok') {
      window.location.href = './teacher.html';
      return;
    }
    errorMsg.textContent = '';
    input.value = '';
    modal.classList.add('open');
    setTimeout(() => input.focus(), 60);
  };

  btn.addEventListener('click', openTeacher);
  closeBtn.addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim() === SITE_CONFIG.teacherPasscode) {
      sessionStorage.setItem(SITE_CONFIG.teacherAuthKey, 'ok');
      modal.classList.remove('open');
      window.location.href = './teacher.html';
    } else {
      errorMsg.textContent = '通行碼錯誤，請重新輸入。';
      input.select();
    }
  });

  if (window.location.hash === '#teacher') {
    openTeacher();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.title = `${SITE_CONFIG.siteName} - ${SITE_CONFIG.siteSubtitle}`;
  renderCategories();
  setupTeacherGate();

  const searchInput = document.getElementById('song-search');
  searchInput.addEventListener('input', (e) => {
    searchKeyword = e.target.value;
    renderSongs();
  });

  loadCatalog();
});
