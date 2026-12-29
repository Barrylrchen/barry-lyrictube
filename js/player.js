// 單曲學習頁核心控制器：YouTube 同步、單句重播、語速、雙語切換、彈跳字典與克漏字測驗
import {
  SITE_CONFIG,
  getLocalSongs,
  getSongPageUrl,
  formatTime,
  escapeHtml
} from './config.js';
import { renderLyricTokens, DictionaryPopover } from './dictionary.js';
import { openQrModal, showToast } from './qrcode-modal.js';

let currentSong = null;
let ytPlayer = null;
let playerReady = false;
let syncTimer = null;

// 播放與練習狀態
let activeLineIndex = -1;
let loopingLineIndex = -1;
let autoPlayMode = true; // true: 連續播放並自動捲動；false: 播完一句自動暫停
let displayMode = 'bilingual'; // bilingual | en-only | blind
let clozeMode = false;
let showFirstLetterHint = true;
let playbackRate = 1;
let pauseOnLookup = true;

let dictPopover = null;

function getSongIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('id') || 'santa-tell-me';
}

function isPreviewMode() {
  const params = new URLSearchParams(window.location.search);
  return params.get('preview') === '1';
}

async function loadSongData(songId) {
  const localSongs = getLocalSongs();
  // 若從教師工作台按「暫存並預覽」(preview=1)，優先讀本機暫存
  if (isPreviewMode() && localSongs[songId]) {
    return localSongs[songId];
  }
  // 否則優先讀取線上已發布的靜態 JSON 歌曲檔
  try {
    const res = await fetch(`./songs/${encodeURIComponent(songId)}.json`, { cache: 'no-cache' });
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // 若尚未上架則退回本機暫存
  }
  if (localSongs[songId]) {
    return localSongs[songId];
  }
  throw new Error(`找不到歌曲資料：${songId}`);
}

function getLineEndTime(index) {
  const lines = currentSong.lyrics || [];
  const line = lines[index];
  if (!line) return 0;
  if (typeof line.end === 'number' && line.end > line.start) return line.end;
  const next = lines[index + 1];
  if (next && typeof next.start === 'number') return Math.max(line.start + 1, next.start - 0.12);
  return line.start + 6;
}

function renderSongHeader() {
  document.title = `${currentSong.title} - ${currentSong.artist} | ${SITE_CONFIG.siteName}`;
  document.getElementById('song-title').textContent = currentSong.title;
  document.getElementById('song-artist').textContent = currentSong.artist;
  document.getElementById('nav-song-title').textContent = `${currentSong.artist} - ${currentSong.title}`;

  const vocabCount = Object.keys(currentSong.vocab || {}).length;
  const clozeBtn = document.getElementById('cloze-toggle-btn');
  if (vocabCount === 0) {
    clozeBtn.title = '此歌曲尚未標記重點單字';
  } else {
    clozeBtn.textContent = `✍️ 克漏字測驗 (${vocabCount}字)`;
  }
}

function renderLyricsList() {
  const listEl = document.getElementById('lyrics-list');
  const lines = currentSong.lyrics || [];
  let html = '';

  lines.forEach((line, idx) => {
    if (line.section) {
      html += `<div class="lyrics-section-tag">[${escapeHtml(line.section)}]</div>`;
    }
    const tokensHtml = renderLyricTokens(line.en || '', currentSong.vocab, {
      clozeMode,
      showFirstLetter: showFirstLetterHint,
      lineIdx: idx
    });
    const isLooping = loopingLineIndex === idx;
    const isActive = activeLineIndex === idx;

    html += `
      <div class="lyric-row ${isActive ? 'active' : ''}" data-index="${idx}">
        <button
          class="lyric-loop-btn ${isLooping ? 'looping' : ''}"
          data-loop-index="${idx}"
          title="${isLooping ? '取消單句循環' : '單句循環重播'}"
          aria-label="單句循環重播"
        >🔁</button>
        <div class="lyric-content">
          <div class="lyric-top-meta">
            <div class="lyric-en">${tokensHtml}</div>
            <span class="lyric-time">${formatTime(line.start)}</span>
          </div>
          ${line.zh ? `<div class="lyric-zh">${escapeHtml(line.zh)}</div>` : ''}
        </div>
      </div>
    `;
  });

  listEl.innerHTML = html;
  applyDisplayModeClass();
  bindLyricInteractions();
}

function applyDisplayModeClass() {
  const listEl = document.getElementById('lyrics-list');
  listEl.classList.remove('mode-en-only', 'mode-blind');
  if (displayMode === 'en-only') listEl.classList.add('mode-en-only');
  if (displayMode === 'blind') listEl.classList.add('mode-blind');
}

function bindLyricInteractions() {
  const listEl = document.getElementById('lyrics-list');

  // 點擊單句循環按鈕
  listEl.querySelectorAll('.lyric-loop-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.loopIndex);
      if (loopingLineIndex === idx) {
        loopingLineIndex = -1;
        showToast('已取消單句循環');
      } else {
        loopingLineIndex = idx;
        seekToLine(idx, true);
        showToast(`🔁 單句循環中（第 ${idx + 1} 句）`);
      }
      updateLoopButtonsUI();
    });
  });

  // 點擊英文單字（彈出字典視窗）
  listEl.querySelectorAll('.lyric-word').forEach((wordEl) => {
    wordEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (displayMode === 'blind') return;
      dictPopover.openForWord(wordEl.dataset.word, wordEl);
    });
    wordEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        dictPopover.openForWord(wordEl.dataset.word, wordEl);
      }
    });
  });

  // 克漏字輸入框避免觸發整句跳轉
  listEl.querySelectorAll('.cloze-input').forEach((input) => {
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const inputs = Array.from(listEl.querySelectorAll('.cloze-input'));
        const next = inputs[inputs.indexOf(input) + 1];
        if (next) next.focus();
      }
    });
  });

  // 點擊整句卡片跳到對應時間播放
  listEl.querySelectorAll('.lyric-row').forEach((row) => {
    row.addEventListener('click', () => {
      const idx = Number(row.dataset.index);
      if (loopingLineIndex !== -1 && loopingLineIndex !== idx) {
        loopingLineIndex = -1;
        updateLoopButtonsUI();
      }
      seekToLine(idx, true);
    });
  });
}

function updateLoopButtonsUI() {
  document.querySelectorAll('.lyric-loop-btn').forEach((btn) => {
    const idx = Number(btn.dataset.loopIndex);
    const active = idx === loopingLineIndex;
    btn.classList.toggle('looping', active);
    btn.title = active ? '取消單句循環' : '單句循環重播';
  });
}

function seekToLine(index, shouldPlay = true) {
  const line = (currentSong.lyrics || [])[index];
  if (!line) return;
  setActiveLine(index, false);
  if (playerReady && ytPlayer) {
    const targetSec = Math.max(0, (line.start || 0) + (currentSong.offset || 0));
    ytPlayer.seekTo(targetSec, true);
    if (shouldPlay) ytPlayer.playVideo();
  }
}

function setActiveLine(index, shouldScroll = true) {
  if (activeLineIndex === index) return;
  activeLineIndex = index;

  const listEl = document.getElementById('lyrics-list');
  const rows = listEl.querySelectorAll('.lyric-row');
  rows.forEach((r) => r.classList.remove('active'));

  const targetRow = listEl.querySelector(`.lyric-row[data-index="${index}"]`);
  if (targetRow) {
    targetRow.classList.add('active');
    if (shouldScroll && autoPlayMode && !clozeMode) {
      targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}

// 同步迴圈
function startSyncLoop() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (!playerReady || !ytPlayer || typeof ytPlayer.getPlayerState !== 'function') return;
    const state = ytPlayer.getPlayerState();
    if (state !== window.YT?.PlayerState?.PLAYING) return;

    const offset = currentSong.offset || 0;
    const now = ytPlayer.getCurrentTime() - offset;
    const lines = currentSong.lyrics || [];
    if (!lines.length) return;

    // 1. 單句循環模式
    if (loopingLineIndex !== -1) {
      const loopLine = lines[loopingLineIndex];
      const loopEnd = getLineEndTime(loopingLineIndex);
      if (now >= loopEnd || now < loopLine.start - 0.5) {
        ytPlayer.seekTo(Math.max(0, loopLine.start + offset), true);
      }
      setActiveLine(loopingLineIndex, false);
      return;
    }

    // 2. 逐句暫停模式（關閉自動連播時）
    if (!autoPlayMode && activeLineIndex !== -1) {
      const curEnd = getLineEndTime(activeLineIndex);
      if (now >= curEnd) {
        ytPlayer.pauseVideo();
        return;
      }
    }

    // 3. 一般同步高亮
    let found = -1;
    for (let i = 0; i < lines.length; i++) {
      if (now >= lines[i].start - 0.08) {
        found = i;
      } else {
        break;
      }
    }
    if (found !== -1) {
      setActiveLine(found, true);
    }
  }, 120);
}

// 載入 YouTube IFrame API
function initYouTubePlayer(youtubeId) {
  const createPlayer = () => {
    ytPlayer = new window.YT.Player('yt-player', {
      videoId: youtubeId,
      playerVars: {
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        cc_load_policy: 0
      },
      events: {
        onReady: () => {
          playerReady = true;
          ytPlayer.setPlaybackRate(playbackRate);
          startSyncLoop();
        }
      }
    });
  };

  if (window.YT && window.YT.Player) {
    createPlayer();
  } else {
    window.onYouTubeIframeAPIReady = createPlayer;
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }
}

// 克漏字批改與重設
function gradeClozeQuiz() {
  const inputs = Array.from(document.querySelectorAll('.cloze-input'));
  if (!inputs.length) return;

  let correct = 0;
  inputs.forEach((input) => {
    const expected = (input.dataset.answer || '').trim().toLowerCase();
    const actual = input.value.trim().toLowerCase();
    const slot = input.parentElement;
    const oldHint = slot.querySelector('.cloze-answer-hint');
    if (oldHint) oldHint.remove();

    input.classList.remove('correct', 'wrong');
    if (actual === expected) {
      input.classList.add('correct');
      correct += 1;
    } else {
      input.classList.add('wrong');
      const hint = document.createElement('span');
      hint.className = 'cloze-answer-hint';
      hint.textContent = input.dataset.answer;
      slot.appendChild(hint);
    }
  });

  const pct = Math.round((correct / inputs.length) * 100);
  document.getElementById('cloze-score-text').textContent =
    `測驗結果：答對 ${correct} / ${inputs.length} 題（正確率 ${pct}%）`;
  showToast(`批改完成！答對 ${correct}/${inputs.length} 題 (${pct}%)`);
}

function resetClozeQuiz() {
  document.getElementById('cloze-score-text').textContent = '克漏字聽力模式：邊聽歌邊填入空格，完成後點「批改對答案」';
  renderLyricsList();
}

function bindControls() {
  // 自動播放模式開關
  const autoToggle = document.getElementById('auto-play-toggle');
  autoToggle.checked = autoPlayMode;
  autoToggle.addEventListener('change', () => {
    autoPlayMode = autoToggle.checked;
    showToast(autoPlayMode ? '已開啟：連續播放並自動同步捲動' : '已切換：播完單句自動暫停');
  });

  // 語速按鈕
  document.querySelectorAll('[data-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      playbackRate = Number(btn.dataset.rate);
      document.querySelectorAll('[data-rate]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (playerReady && ytPlayer) {
        ytPlayer.setPlaybackRate(playbackRate);
      }
      showToast(`播放速度已調整為 ${playbackRate}x`);
    });
  });

  // 顯示模式按鈕（雙語 / 純英 / 盲聽）
  document.querySelectorAll('[data-display]').forEach((btn) => {
    btn.addEventListener('click', () => {
      displayMode = btn.dataset.display;
      document.querySelectorAll('[data-display]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      applyDisplayModeClass();
    });
  });

  // 克漏字切換按鈕
  const clozeToggleBtn = document.getElementById('cloze-toggle-btn');
  const clozeBar = document.getElementById('cloze-bar');
  clozeToggleBtn.addEventListener('click', () => {
    const vocabCount = Object.keys(currentSong.vocab || {}).length;
    if (vocabCount === 0) {
      showToast('這首歌尚未標記重點單字，老師可在教師工作台標記！');
      return;
    }
    clozeMode = !clozeMode;
    clozeToggleBtn.classList.toggle('btn-amber', clozeMode);
    clozeBar.classList.toggle('active', clozeMode);
    if (clozeMode && displayMode === 'blind') {
      displayMode = 'bilingual';
      document.querySelectorAll('[data-display]').forEach((b) =>
        b.classList.toggle('active', b.dataset.display === 'bilingual')
      );
    }
    document.getElementById('cloze-score-text').textContent =
      '克漏字聽力模式：邊聽歌邊填入空格，完成後點「批改對答案」';
    renderLyricsList();
  });

  document.getElementById('cloze-grade-btn').addEventListener('click', gradeClozeQuiz);
  document.getElementById('cloze-reset-btn').addEventListener('click', resetClozeQuiz);
  document.getElementById('cloze-hint-toggle').addEventListener('change', (e) => {
    showFirstLetterHint = e.target.checked;
    renderLyricsList();
  });

  // QR Code 彈窗按鈕
  document.getElementById('song-qr-btn').addEventListener('click', () => {
    openQrModal({
      title: currentSong.title,
      artist: currentSong.artist,
      slug: currentSong.id,
      url: getSongPageUrl(currentSong.id)
    });
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  dictPopover = new DictionaryPopover({
    onBeforeOpen: () => {
      if (pauseOnLookup && playerReady && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
        ytPlayer.pauseVideo();
      }
    }
  });

  const songId = getSongIdFromUrl();
  try {
    currentSong = await loadSongData(songId);
    dictPopover.setSongVocab(currentSong.vocab);
    renderSongHeader();
    renderLyricsList();
    bindControls();
    initYouTubePlayer(currentSong.youtubeId);
  } catch (err) {
    document.getElementById('lyrics-list').innerHTML = `
      <div style="padding:36px 20px;text-align:center;color:var(--text-secondary);">
        <p style="font-size:1.05rem;color:var(--accent-red);font-weight:700;">⚠️ ${escapeHtml(err.message)}</p>
        <a href="./index.html" class="btn btn-primary" style="margin-top:12px;">返回歌曲目錄</a>
      </div>
    `;
  }
});
