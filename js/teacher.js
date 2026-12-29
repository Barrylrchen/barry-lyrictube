// 教師工作台控制器：搜尋雙字幕（YouTube 官方優先 + LRCLIB）、匯入 Word/SRT/LRC、空白鍵打點對時、重點字標記與匯出
import {
  SITE_CONFIG,
  resolveSelectableCategories,
  saveLocalCategories,
  normalizeSongCategories,
  getCategoryLabels,
  getLocalSongs,
  saveLocalSong,
  getSongPageUrl,
  extractYouTubeId,
  escapeHtml
} from './config.js';
import {
  parseBilingualText,
  parseLrcText,
  parseSrtText,
  parseDocxFile
} from './docx-parser.js';
import { normalizeWordKey } from './dictionary.js';
import { openQrModal, showToast } from './qrcode-modal.js';

let songState = {
  id: '',
  title: '',
  artist: '',
  youtubeId: '',
  category: 'exam',
  categories: ['exam'],
  offset: 0,
  vocab: {},
  lyrics: []
};

let ytPlayer = null;
let ytReady = false;
let tapSyncActive = false;
let tapIndex = 0;
let showVocabChips = false;
let availableCategories = resolveSelectableCategories();
let editingCategoryId = null;

// 權限驗證
function checkTeacherAuth() {
  const authed = sessionStorage.getItem(SITE_CONFIG.teacherAuthKey) === 'ok';
  document.getElementById('auth-gate').style.display = authed ? 'none' : 'block';
  document.getElementById('teacher-app').style.display = authed ? 'block' : 'none';
  if (authed) {
    initTeacherWorkspace();
  }
}

function setupAuthForm() {
  const form = document.getElementById('gate-form');
  const input = document.getElementById('gate-input');
  const err = document.getElementById('gate-error');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim() === SITE_CONFIG.teacherPasscode) {
      sessionStorage.setItem(SITE_CONFIG.teacherAuthKey, 'ok');
      checkTeacherAuth();
    } else {
      err.textContent = '通行碼錯誤，請重新輸入。';
      input.select();
    }
  });
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `song-${Date.now()}`;
}

function makeCategoryId(label) {
  const ascii = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  let base = ascii || `cat-${Date.now().toString(36)}`;
  let candidate = base;
  let n = 2;
  const existing = new Set(availableCategories.map((c) => c.id));
  while (existing.has(candidate) || candidate === 'all') {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

function updateCategoryTriggerSummary() {
  const summaryEl = document.getElementById('category-dropdown-summary');
  if (!summaryEl) return;
  const labels = getCategoryLabels(songState.categories || [], availableCategories);
  if (!labels.length) {
    summaryEl.innerHTML = `<span style="color:var(--text-muted);">未選擇分類</span>`;
    return;
  }
  summaryEl.innerHTML = labels
    .map((label) => `<span class="category-summary-chip">${escapeHtml(label)}</span>`)
    .join('');
}

function renderCategoryCheckboxes() {
  const container = document.getElementById('meta-categories');
  if (!container) return;

  // 若目前歌曲有不在清單中的舊分類 ID，自動補進清單以免遺失
  const selectedIds = normalizeSongCategories(songState);
  selectedIds.forEach((id) => {
    if (!availableCategories.some((c) => c.id === id)) {
      availableCategories.push({ id, label: id });
    }
  });
  const selectedSet = new Set(selectedIds);

  container.innerHTML = availableCategories
    .map((cat) => {
      const checked = selectedSet.has(cat.id);
      if (editingCategoryId === cat.id) {
        return `
          <div class="category-checkbox-row ${checked ? 'checked' : ''}" data-cat-row="${escapeHtml(cat.id)}">
            <input
              type="text"
              class="form-control category-edit-input"
              data-edit-input="${escapeHtml(cat.id)}"
              value="${escapeHtml(cat.label)}"
              maxlength="24"
            />
            <div class="category-row-actions">
              <button type="button" class="category-icon-btn" data-save-cat="${escapeHtml(cat.id)}" title="儲存名稱">✓</button>
              <button type="button" class="category-icon-btn" data-cancel-edit="1" title="取消">✕</button>
            </div>
          </div>
        `;
      }
      return `
        <div class="category-checkbox-row ${checked ? 'checked' : ''}" data-cat-row="${escapeHtml(cat.id)}">
          <label class="category-checkbox-label">
            <input type="checkbox" name="meta-category" value="${escapeHtml(cat.id)}" ${checked ? 'checked' : ''} />
            <span>${escapeHtml(cat.label)}</span>
          </label>
          <div class="category-row-actions">
            <button type="button" class="category-icon-btn" data-edit-cat="${escapeHtml(cat.id)}" title="更改分類名稱">✏️</button>
            <button type="button" class="category-icon-btn danger" data-del-cat="${escapeHtml(cat.id)}" title="刪除此分類">🗑️</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      cb.closest('.category-checkbox-row')?.classList.toggle('checked', cb.checked);
      const selected = getSelectedCategories();
      songState.categories = selected;
      songState.category = selected[0] || '';
      updateCategoryTriggerSummary();
    });
  });

  container.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      editingCategoryId = btn.dataset.editCat;
      renderCategoryCheckboxes();
      const inp = container.querySelector(`input[data-edit-input="${CSS.escape(editingCategoryId)}"]`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
  });

  const commitEdit = (catId) => {
    const inp = container.querySelector(`input[data-edit-input="${CSS.escape(catId)}"]`);
    const newLabel = (inp?.value || '').trim();
    if (!newLabel) {
      showToast('分類名稱不能為空');
      return;
    }
    const dup = availableCategories.some((c) => c.id !== catId && c.label === newLabel);
    if (dup) {
      showToast('已有相同名稱的分類');
      return;
    }
    const target = availableCategories.find((c) => c.id === catId);
    if (target) {
      target.label = newLabel;
      availableCategories = saveLocalCategories(availableCategories);
      showToast(`已將分類名稱改為「${newLabel}」`);
    }
    editingCategoryId = null;
    renderCategoryCheckboxes();
    updateCategoryTriggerSummary();
  };

  container.querySelectorAll('[data-save-cat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      commitEdit(btn.dataset.saveCat);
    });
  });

  container.querySelectorAll('input[data-edit-input]').forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEdit(inp.dataset.editInput);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        editingCategoryId = null;
        renderCategoryCheckboxes();
      }
    });
  });

  container.querySelectorAll('[data-cancel-edit]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      editingCategoryId = null;
      renderCategoryCheckboxes();
    });
  });

  container.querySelectorAll('[data-del-cat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const catId = btn.dataset.delCat;
      if (availableCategories.length <= 1) {
        showToast('至少需保留一個分類');
        return;
      }
      const target = availableCategories.find((c) => c.id === catId);
      if (!confirm(`確定要刪除分類「${target?.label || catId}」嗎？`)) return;
      availableCategories = saveLocalCategories(availableCategories.filter((c) => c.id !== catId));
      songState.categories = (songState.categories || []).filter((id) => id !== catId);
      songState.category = songState.categories[0] || '';
      renderCategoryCheckboxes();
      updateCategoryTriggerSummary();
      showToast(`已刪除分類「${target?.label || catId}」`);
    });
  });

  updateCategoryTriggerSummary();
}

function addNewCategoryFromInput() {
  const input = document.getElementById('new-category-input');
  const label = (input?.value || '').trim();
  if (!label) {
    showToast('請輸入新分類名稱');
    input?.focus();
    return;
  }
  const existing = availableCategories.find((c) => c.label === label);
  if (existing) {
    if (!songState.categories.includes(existing.id)) {
      songState.categories = [...songState.categories, existing.id];
      songState.category = songState.categories[0] || '';
    }
    input.value = '';
    renderCategoryCheckboxes();
    showToast(`分類「${label}」已存在，已為您勾選`);
    return;
  }

  const newCat = { id: makeCategoryId(label), label };
  availableCategories = saveLocalCategories([...availableCategories, newCat]);
  songState.categories = [...(songState.categories || []), newCat.id];
  songState.category = songState.categories[0] || '';
  input.value = '';
  renderCategoryCheckboxes();
  showToast(`已新增並勾選分類「${label}」`);
}

function setupCategoryDropdown() {
  const dropdown = document.getElementById('category-dropdown');
  const trigger = document.getElementById('category-dropdown-trigger');
  const menu = document.getElementById('category-dropdown-menu');
  const addBtn = document.getElementById('add-category-btn');
  const addInput = document.getElementById('new-category-input');
  if (!dropdown || !trigger || !menu) return;

  const setOpen = (open) => {
    dropdown.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open && editingCategoryId) {
      editingCategoryId = null;
      renderCategoryCheckboxes();
    }
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!dropdown.classList.contains('open'));
  });

  menu.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  document.addEventListener('click', () => {
    if (dropdown.classList.contains('open')) setOpen(false);
  });

  addBtn?.addEventListener('click', addNewCategoryFromInput);
  addInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addNewCategoryFromInput();
    }
  });
}

function getSelectedCategories() {
  if (editingCategoryId) {
    return [...(songState.categories || [])];
  }
  return Array.from(
    document.querySelectorAll('#meta-categories input[type="checkbox"]:checked')
  ).map((cb) => cb.value);
}

function syncCategoryCheckboxes(categories) {
  songState.categories = categories;
  songState.category = categories[0] || '';
  renderCategoryCheckboxes();
}

function syncFormFromState() {
  const categories = normalizeSongCategories(songState);
  songState.categories = categories;
  songState.category = categories[0] || '';

  document.getElementById('meta-title').value = songState.title || '';
  document.getElementById('meta-artist').value = songState.artist || '';
  document.getElementById('meta-id').value = songState.id || '';
  document.getElementById('meta-yt').value = songState.youtubeId || '';
  syncCategoryCheckboxes(categories);
  document.getElementById('meta-offset').value = String(songState.offset || 0);
  loadYouTubePreview(songState.youtubeId);
  renderEditorLines();
  renderVocabTable();
}

function syncStateFromForm() {
  songState.title = document.getElementById('meta-title').value.trim();
  songState.artist = document.getElementById('meta-artist').value.trim();
  songState.id = document.getElementById('meta-id').value.trim() || slugify(songState.title);
  songState.youtubeId = extractYouTubeId(document.getElementById('meta-yt').value);
  const selectedCategories = getSelectedCategories();
  songState.categories = selectedCategories;
  songState.category = selectedCategories[0] || '';
  songState.offset = Number(document.getElementById('meta-offset').value) || 0;
}

// 載入 YouTube 預覽播放器
function loadYouTubePreview(ytId) {
  const cleanId = extractYouTubeId(ytId);
  if (!cleanId) return;
  if (ytReady && ytPlayer && typeof ytPlayer.cueVideoById === 'function') {
    ytPlayer.cueVideoById(cleanId);
    return;
  }
  const create = () => {
    ytPlayer = new window.YT.Player('teacher-yt-player', {
      videoId: cleanId,
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
      events: {
        onReady: () => {
          ytReady = true;
        }
      }
    });
  };
  if (window.YT && window.YT.Player) {
    create();
  } else {
    window.onYouTubeIframeAPIReady = create;
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    }
  }
}

// 渲染歌詞編輯列表
function renderEditorLines() {
  const container = document.getElementById('editor-lines');
  const countBadge = document.getElementById('line-count-badge');
  countBadge.textContent = `${songState.lyrics.length} 句`;

  if (!songState.lyrics.length) {
    container.innerHTML = `
      <div style="text-align:center;padding:32px;color:var(--text-secondary);background:var(--bg-main);border-radius:var(--radius-md);border:1px dashed var(--border-subtle);">
        尚未匯入歌詞。請從左側「搜尋雙字幕」或「匯入 Word / SRT / LRC 檔案」開始！
      </div>
    `;
    return;
  }

  container.innerHTML = songState.lyrics
    .map((line, idx) => {
      const isTapTarget = tapSyncActive && tapIndex === idx;
      let chipsHtml = '';
      if (showVocabChips && line.en) {
        const words = line.en.match(/[A-Za-z][A-Za-z'-]*[A-Za-z]|[A-Za-z]/g) || [];
        const uniqueWords = [...new Set(words)];
        chipsHtml = `
          <div class="vocab-chips-row">
            ${uniqueWords
              .map((w) => {
                const key = normalizeWordKey(w);
                const selected = Boolean(songState.vocab[key]);
                return `<button type="button" class="vocab-chip ${selected ? 'selected' : ''}" data-vocab-word="${escapeHtml(key)}">${escapeHtml(w)}</button>`;
              })
              .join('')}
          </div>
        `;
      }

      return `
        <div class="editor-line-card ${isTapTarget ? 'tap-current' : ''}" data-idx="${idx}">
          <div style="display:flex;flex-direction:column;gap:4px;">
            <input type="number" step="0.1" class="time-input" data-field="start" value="${Number(line.start || 0).toFixed(2)}" title="開始秒數" />
            <button type="button" class="btn btn-sm" data-action="seek" style="padding:3px 6px;font-size:0.75rem;">▶ 試聽</button>
          </div>
          <div class="line-inputs">
            <input type="text" data-field="en" value="${escapeHtml(line.en || '')}" placeholder="英文歌詞" />
            <input type="text" data-field="zh" value="${escapeHtml(line.zh || '')}" placeholder="繁體中文翻譯" />
            ${chipsHtml}
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <button type="button" class="btn btn-sm" data-action="stamp" title="填入目前影片時間">⏱️</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="remove" title="刪除此句">✕</button>
          </div>
        </div>
      `;
    })
    .join('');

  // 綁定輸入與按鈕事件
  container.querySelectorAll('.editor-line-card').forEach((card) => {
    const idx = Number(card.dataset.idx);
    card.querySelectorAll('input[data-field]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const field = inp.dataset.field;
        songState.lyrics[idx][field] = field === 'start' ? Number(inp.value) || 0 : inp.value;
      });
    });

    card.querySelector('[data-action="seek"]').addEventListener('click', () => {
      if (ytReady && ytPlayer) {
        ytPlayer.seekTo(Math.max(0, (songState.lyrics[idx].start || 0) + (songState.offset || 0)), true);
        ytPlayer.playVideo();
      }
    });

    card.querySelector('[data-action="stamp"]').addEventListener('click', () => {
      if (ytReady && ytPlayer) {
        const now = Number(Math.max(0, ytPlayer.getCurrentTime() - (songState.offset || 0)).toFixed(2));
        songState.lyrics[idx].start = now;
        card.querySelector('input[data-field="start"]').value = now.toFixed(2);
        showToast(`已將第 ${idx + 1} 句設為 ${now} 秒`);
      }
    });

    card.querySelector('[data-action="remove"]').addEventListener('click', () => {
      songState.lyrics.splice(idx, 1);
      renderEditorLines();
    });

    card.querySelectorAll('.vocab-chip').forEach((chip) => {
      chip.addEventListener('click', async () => {
        const key = chip.dataset.vocabWord;
        if (songState.vocab[key]) {
          delete songState.vocab[key];
        } else {
          songState.vocab[key] = { pos: '', zh: '查詢中...', phonetic: '' };
          renderEditorLines();
          renderVocabTable();
          // 自動查詢繁中釋義初稿
          const autoInfo = await quickLookupWord(key);
          if (songState.vocab[key]) {
            songState.vocab[key] = autoInfo;
          }
        }
        renderEditorLines();
        renderVocabTable();
      });
    });
  });
}

async function quickLookupWord(word) {
  const res = { pos: '', zh: '', phonetic: '' };
  try {
    const [d, z] = await Promise.all([
      fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-TW`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    ]);
    if (Array.isArray(d) && d[0]) {
      res.phonetic = d[0].phonetic || (d[0].phonetics || []).find((p) => p.text)?.text || '';
      res.pos = d[0].meanings?.[0]?.partOfSpeech || '';
    }
    if (z?.responseData?.translatedText) {
      res.zh = z.responseData.translatedText.trim();
    }
  } catch {
    // 忽略
  }
  return res;
}

// 渲染重點單字表
function renderVocabTable() {
  const table = document.getElementById('vocab-table');
  const keys = Object.keys(songState.vocab || {});
  document.getElementById('vocab-count-badge').textContent = `${keys.length} 字`;

  if (!keys.length) {
    table.innerHTML = `<div style="font-size:0.84rem;color:var(--text-muted);">尚未標記必考重點字。點擊上方「⭐ 標記必考重點字」按鈕即可直接從歌詞中點選單字！</div>`;
    return;
  }

  table.innerHTML = keys
    .map((k) => {
      const v = songState.vocab[k];
      return `
        <div class="vocab-row" data-key="${escapeHtml(k)}">
          <strong style="color:#fde68a;font-size:0.9rem;">${escapeHtml(k)}</strong>
          <input type="text" class="form-control" style="padding:5px 7px;font-size:0.8rem;" data-vfield="pos" value="${escapeHtml(v.pos || '')}" placeholder="詞性" />
          <input type="text" class="form-control" style="padding:5px 7px;font-size:0.84rem;" data-vfield="zh" value="${escapeHtml(v.zh || '')}" placeholder="繁中解釋" />
          <button type="button" class="btn btn-sm btn-danger" data-vdel="${escapeHtml(k)}">✕</button>
        </div>
      `;
    })
    .join('');

  table.querySelectorAll('.vocab-row').forEach((row) => {
    const key = row.dataset.key;
    row.querySelectorAll('input[data-vfield]').forEach((inp) => {
      inp.addEventListener('change', () => {
        songState.vocab[key][inp.dataset.vfield] = inp.value;
      });
    });
    row.querySelector('[data-vdel]').addEventListener('click', () => {
      delete songState.vocab[key];
      renderVocabTable();
      if (showVocabChips) renderEditorLines();
    });
  });
}

// 優先抓取 YouTube 官方字幕（Vercel API）
async function fetchYouTubeOfficialCaptions() {
  syncStateFromForm();
  const statusEl = document.getElementById('search-status');
  if (!songState.youtubeId) {
    showToast('請先貼上 YouTube 影片網址或 ID！');
    return;
  }
  statusEl.innerHTML = '⏳ 正在嘗試抓取 YouTube 官方英／繁中字幕...';
  try {
    const res = await fetch(`${SITE_CONFIG.youtubeCaptionsApi}?v=${encodeURIComponent(songState.youtubeId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data.lyrics) && data.lyrics.length > 0) {
      songState.lyrics = data.lyrics;
      renderEditorLines();
      statusEl.innerHTML = `<span style="color:var(--accent-green);">✅ 成功抓取 YouTube 官方字幕（共 ${data.lyrics.length} 句）！</span>`;
      showToast('已載入 YouTube 官方字幕！');
      return;
    }
    throw new Error(data.error || '此影片未提供公開官方字幕');
  } catch {
    statusEl.innerHTML = `
      <div style="color:#fbbf24;font-size:0.82rem;line-height:1.5;">
        ⚠️ 目前環境（純靜態 GitHub Pages）無法直接跨網域讀取 YouTube 字幕，或此影片無官方字幕。<br/>
        👉 您可直接點下方「<strong>搜尋 LRCLIB 時間軸歌詞</strong>」，或在本機執行 <code>python scripts/fetch_youtube_subs.py</code> 抓取官方字幕 JSON 後匯入！
      </div>
    `;
  }
}

// 搜尋 LRCLIB 時間軸歌詞
async function searchLrclib() {
  syncStateFromForm();
  const q = document.getElementById('lrclib-query').value.trim() || `${songState.artist} ${songState.title}`.trim();
  const statusEl = document.getElementById('search-status');
  const resultsEl = document.getElementById('search-results');

  if (!q) {
    showToast('請輸入歌曲名稱或歌手關鍵字');
    return;
  }

  statusEl.textContent = `🔍 正在搜尋「${q}」的時間軸歌詞...`;
  resultsEl.innerHTML = '';

  try {
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error('LRCLIB 連線失敗');
    const items = await res.json();
    const synced = items.filter((it) => it.syncedLyrics);

    if (!synced.length) {
      statusEl.textContent = '找不到附帶時間軸的歌詞，建議匯入 Word/純文字後使用「空白鍵打點對時」。';
      return;
    }

    statusEl.textContent = `找到 ${synced.length} 筆同步歌詞，請點選最符合的一筆：`;
    resultsEl.innerHTML = synced
      .slice(0, 6)
      .map(
        (it, idx) => `
        <div class="search-result-item">
          <div>
            <strong>${escapeHtml(it.trackName)}</strong> - ${escapeHtml(it.artistName)}
            <div style="font-size:0.76rem;color:var(--text-muted);">時長 ${Math.round(it.duration || 0)} 秒</div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" data-pick-lrc="${idx}">套用時間軸</button>
        </div>
      `
      )
      .join('');

    resultsEl.querySelectorAll('[data-pick-lrc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = synced[Number(btn.dataset.pickLrc)];
        const parsed = parseLrcText(picked.syncedLyrics);

        // 若老師已先匯入中文歌詞，嘗試依英文句相似度保留中文翻譯
        if (songState.lyrics.length > 0 && songState.lyrics.some((l) => l.zh)) {
          const zhLookup = new Map();
          songState.lyrics.forEach((l) => {
            const norm = (l.en || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            if (norm && l.zh) zhLookup.set(norm, l.zh);
          });
          parsed.forEach((p) => {
            const norm = (p.en || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            if (zhLookup.has(norm)) p.zh = zhLookup.get(norm);
          });
        }

        if (!songState.title) songState.title = picked.trackName;
        if (!songState.artist) songState.artist = picked.artistName;
        if (!songState.id) songState.id = slugify(picked.trackName);
        songState.lyrics = parsed;
        syncFormFromState();
        showToast(`已套用 ${parsed.length} 句時間軸歌詞！`);
      });
    });
  } catch (err) {
    statusEl.textContent = `搜尋失敗：${err.message}`;
  }
}

// 一鍵補上繁體中文翻譯初稿
async function autoTranslateMissingZh() {
  const missing = songState.lyrics.filter((l) => l.en && !l.zh);
  if (!missing.length) {
    showToast('所有句子都已經有中文翻譯了！');
    return;
  }
  const btn = document.getElementById('auto-translate-btn');
  btn.disabled = true;
  btn.textContent = `翻譯中 (0/${missing.length})...`;

  let done = 0;
  for (const line of missing) {
    try {
      const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(line.en)}&langpair=en|zh-TW`);
      if (r.ok) {
        const d = await r.json();
        if (d?.responseData?.translatedText) {
          line.zh = d.responseData.translatedText.trim();
        }
      }
    } catch {
      // 忽略單句失敗
    }
    done += 1;
    btn.textContent = `翻譯中 (${done}/${missing.length})...`;
  }

  btn.disabled = false;
  btn.textContent = '🌐 自動補上繁中翻譯初稿';
  renderEditorLines();
  showToast('已完成中文翻譯初稿，老師可在右側微調！');
}

// 空白鍵打點對時
function recordTapTimestamp() {
  if (!tapSyncActive || !songState.lyrics.length) return;
  if (!ytReady || !ytPlayer) {
    showToast('請先在左側輸入 YouTube 網址並載入影片');
    return;
  }
  if (tapIndex >= songState.lyrics.length) {
    stopTapSync();
    showToast('🎉 所有歌詞皆已打點完成！');
    return;
  }
  const now = Number(Math.max(0, ytPlayer.getCurrentTime() - (songState.offset || 0)).toFixed(2));
  songState.lyrics[tapIndex].start = now;
  tapIndex += 1;
  updateTapUI();
  renderEditorLines();

  const targetCard = document.querySelector(`.editor-line-card[data-idx="${tapIndex}"]`);
  if (targetCard) targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function updateTapUI() {
  const indicator = document.getElementById('tap-indicator');
  const toggleBtn = document.getElementById('tap-sync-toggle');
  if (tapSyncActive) {
    toggleBtn.textContent = '⏹ 停止打點';
    toggleBtn.classList.add('btn-danger');
    indicator.textContent =
      tapIndex < songState.lyrics.length
        ? `打點中：唱到第 ${tapIndex + 1} 句時按「空白鍵」`
        : '✅ 全部句子已完成打點！';
  } else {
    toggleBtn.textContent = '⏱️ 空白鍵打點對時';
    toggleBtn.classList.remove('btn-danger');
    indicator.textContent = '';
  }
}

function stopTapSync() {
  tapSyncActive = false;
  updateTapUI();
  renderEditorLines();
}

// 匯出 JSON 檔案
function downloadJson(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 載入既有歌曲選單
async function populateExistingSongsDropdown() {
  const select = document.getElementById('load-existing-select');
  let list = [];
  try {
    const res = await fetch('./songs/catalog.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.categories) && data.categories.length) {
        availableCategories = resolveSelectableCategories(data.categories);
        renderCategoryCheckboxes();
      }
      list = data.songs || [];
    }
  } catch {
    // 忽略
  }
  const localSongs = Object.values(getLocalSongs());
  const seen = new Set(list.map((s) => s.id));
  localSongs.forEach((s) => {
    if (!seen.has(s.id)) list.push(s);
  });

  select.innerHTML =
    `<option value="">-- 載入現有歌曲來編輯 --</option>` +
    list.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.artist)} - ${escapeHtml(s.title)}</option>`).join('');
}

function initTeacherWorkspace() {
  setupCategoryDropdown();
  renderCategoryCheckboxes();
  populateExistingSongsDropdown();

  // 分頁切換
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
    });
  });

  // 載入既有歌曲
  document.getElementById('load-existing-select').addEventListener('change', async (e) => {
    const id = e.target.value;
    if (!id) return;
    const localMap = getLocalSongs();
    if (localMap[id]) {
      songState = structuredClone(localMap[id]);
      syncFormFromState();
      showToast(`已載入本機歌曲：${songState.title}`);
      return;
    }
    try {
      const res = await fetch(`./songs/${encodeURIComponent(id)}.json`, { cache: 'no-cache' });
      if (res.ok) {
        songState = await res.json();
        syncFormFromState();
        showToast(`已載入歌曲：${songState.title}`);
      }
    } catch {
      showToast('載入歌曲失敗');
    }
  });

  // 影片連結輸入自動載入預覽
  document.getElementById('meta-yt').addEventListener('change', (e) => {
    const ytId = extractYouTubeId(e.target.value);
    if (ytId) {
      e.target.value = ytId;
      songState.youtubeId = ytId;
      loadYouTubePreview(ytId);
    }
  });

  document.getElementById('meta-title').addEventListener('blur', (e) => {
    if (!document.getElementById('meta-id').value.trim() && e.target.value.trim()) {
      document.getElementById('meta-id').value = slugify(e.target.value);
    }
  });

  // 搜尋按鈕
  document.getElementById('fetch-yt-subs-btn').addEventListener('click', fetchYouTubeOfficialCaptions);
  document.getElementById('search-lrclib-btn').addEventListener('click', searchLrclib);
  document.getElementById('auto-translate-btn').addEventListener('click', autoTranslateMissingZh);

  // 檔案匯入（.docx / .srt / .lrc / .json / .txt）
  const fileInput = document.getElementById('file-import-input');
  const dropzone = document.getElementById('file-dropzone');

  const handleFile = async (file) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.docx')) {
        const parsed = await parseDocxFile(file);
        if (parsed.title && !songState.title) songState.title = parsed.title;
        if (parsed.artist && !songState.artist) songState.artist = parsed.artist;
        if (!songState.id && songState.title) songState.id = slugify(songState.title);
        songState.lyrics = parsed.lyrics;
        syncFormFromState();
        showToast(`成功匯入 Word 歌詞（共 ${parsed.lyrics.length} 句，已自動展開重複副歌）！`);
      } else if (name.endsWith('.json')) {
        const data = JSON.parse(await file.text());
        const normalizedCats = normalizeSongCategories(data);
        songState = {
          ...songState,
          ...data,
          categories: normalizedCats,
          category: normalizedCats[0] || ''
        };
        syncFormFromState();
        showToast(`已匯入 JSON 歌曲檔：${songState.title || file.name}`);
      } else if (name.endsWith('.srt')) {
        songState.lyrics = parseSrtText(await file.text());
        renderEditorLines();
        showToast(`已匯入 SRT 字幕（共 ${songState.lyrics.length} 句）`);
      } else if (name.endsWith('.lrc')) {
        songState.lyrics = parseLrcText(await file.text());
        renderEditorLines();
        showToast(`已匯入 LRC 字幕（共 ${songState.lyrics.length} 句）`);
      } else {
        const parsed = parseBilingualText(await file.text());
        songState.lyrics = parsed.lyrics;
        renderEditorLines();
        showToast(`已匯入文字歌詞（共 ${parsed.lyrics.length} 句）`);
      }
    } catch (err) {
      showToast(`匯入失敗：${err.message}`);
    }
  };

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFile(e.dataTransfer.files[0]);
  });

  // 純文字貼上解析
  document.getElementById('parse-paste-btn').addEventListener('click', () => {
    const raw = document.getElementById('paste-lyrics-input').value;
    if (!raw.trim()) return;
    const parsed = parseBilingualText(raw);
    if (parsed.title && !songState.title) songState.title = parsed.title;
    if (parsed.artist && !songState.artist) songState.artist = parsed.artist;
    songState.lyrics = parsed.lyrics;
    syncFormFromState();
    showToast(`已解析 ${parsed.lyrics.length} 句雙語歌詞！`);
  });

  // 空白鍵對時
  document.getElementById('tap-sync-toggle').addEventListener('click', () => {
    if (tapSyncActive) {
      stopTapSync();
    } else {
      if (!songState.lyrics.length) {
        showToast('請先匯入歌詞再開始打點對時');
        return;
      }
      tapSyncActive = true;
      tapIndex = 0;
      updateTapUI();
      renderEditorLines();
      if (ytReady && ytPlayer) {
        ytPlayer.seekTo(0, true);
        ytPlayer.playVideo();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!tapSyncActive) return;
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      recordTapTimestamp();
    }
  });

  // 時間軸整體平移
  document.getElementById('offset-minus-btn').addEventListener('click', () => {
    songState.offset = Number(((songState.offset || 0) - 0.5).toFixed(2));
    document.getElementById('meta-offset').value = String(songState.offset);
    showToast(`整體時間軸平移：${songState.offset} 秒`);
  });
  document.getElementById('offset-plus-btn').addEventListener('click', () => {
    songState.offset = Number(((songState.offset || 0) + 0.5).toFixed(2));
    document.getElementById('meta-offset').value = String(songState.offset);
    showToast(`整體時間軸平移：${songState.offset} 秒`);
  });

  // 重點字標記模式切換
  document.getElementById('toggle-vocab-mode-btn').addEventListener('click', (e) => {
    showVocabChips = !showVocabChips;
    e.currentTarget.classList.toggle('btn-amber', showVocabChips);
    renderEditorLines();
  });

  // 新增單句
  document.getElementById('add-line-btn').addEventListener('click', () => {
    const lastStart = songState.lyrics.length ? songState.lyrics[songState.lyrics.length - 1].start + 3 : 0;
    songState.lyrics.push({ start: Number(lastStart.toFixed(2)), en: '', zh: '', section: '' });
    renderEditorLines();
  });

  // 暫存並預覽
  document.getElementById('preview-song-btn').addEventListener('click', () => {
    syncStateFromForm();
    if (!songState.title || !songState.youtubeId) {
      showToast('請填寫「歌名」與「YouTube 影片網址/ID」');
      return;
    }
    saveLocalSong(songState);
    showToast('已暫存至本機，正在開啟單曲預覽頁...');
    window.open(`./song.html?id=${encodeURIComponent(songState.id)}&preview=1`, '_blank');
  });

  // 下載單曲 JSON
  document.getElementById('export-song-btn').addEventListener('click', () => {
    syncStateFromForm();
    if (!songState.title || !songState.youtubeId) {
      showToast('請先填寫歌名與 YouTube ID');
      return;
    }
    downloadJson(`${songState.id}.json`, songState);
    showToast(`已下載 ${songState.id}.json（請放入 songs/ 資料夾）`);
  });

  // 下載更新後的 catalog.json
  document.getElementById('export-catalog-btn').addEventListener('click', async () => {
    syncStateFromForm();
    let catalog = { songs: [] };
    try {
      const res = await fetch('./songs/catalog.json', { cache: 'no-cache' });
      if (res.ok) catalog = await res.json();
    } catch {
      // 忽略
    }
    const categories = songState.categories || [];
    const categoryLabels = getCategoryLabels(categories, availableCategories);
    const summary = {
      id: songState.id,
      title: songState.title,
      artist: songState.artist,
      youtubeId: songState.youtubeId,
      category: categories[0] || '',
      categories,
      categoryLabel: categoryLabels[0] || '未分類',
      categoryLabels,
      vocabCount: Object.keys(songState.vocab || {}).length,
      lineCount: songState.lyrics.length
    };
    const idx = catalog.songs.findIndex((s) => s.id === songState.id);
    if (idx >= 0) catalog.songs[idx] = summary;
    else catalog.songs.push(summary);

    // 同步將最新分類清單寫入 catalog.json，並更新所有既有歌曲的分類標籤名稱
    catalog.categories = availableCategories;
    catalog.songs = catalog.songs.map((s) => {
      const sCats = normalizeSongCategories(s);
      const sLabels = getCategoryLabels(sCats, availableCategories);
      return {
        ...s,
        category: sCats[0] || '',
        categories: sCats,
        categoryLabel: sLabels[0] || '未分類',
        categoryLabels: sLabels
      };
    });

    downloadJson('catalog.json', catalog);
    showToast('已下載更新後的 catalog.json（含最新分類清單，請覆蓋 songs/catalog.json）');
  });

  // 產生 QR Code
  document.getElementById('teacher-qr-btn').addEventListener('click', () => {
    syncStateFromForm();
    if (!songState.id) {
      showToast('請先填寫歌名與歌曲代碼');
      return;
    }
    openQrModal({
      title: songState.title || songState.id,
      artist: songState.artist,
      slug: songState.id,
      url: getSongPageUrl(songState.id)
    });
  });

  renderEditorLines();
  renderVocabTable();
}

document.addEventListener('DOMContentLoaded', () => {
  setupAuthForm();
  checkTeacherAuth();
});
