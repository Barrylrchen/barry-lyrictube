// 英文單字底線斷詞與彈跳字典模組
import { SITE_CONFIG, escapeHtml } from './config.js';

// 常見縮寫與高頻歌詞字內建備援（確保斷詞與離線查詢體驗流暢）
const BUILTIN_COMMON = {
  "you're": { pos: '縮寫', zh: '你是（you are）', phonetic: '/jʊr/' },
  "don't": { pos: '縮寫', zh: '不要（do not）', phonetic: '/doʊnt/' },
  "won't": { pos: '縮寫', zh: '不會、將不（will not）', phonetic: '/woʊnt/' },
  "can't": { pos: '縮寫', zh: '不能、無法（cannot）', phonetic: '/kænt/' },
  "i'm": { pos: '縮寫', zh: '我是（I am）', phonetic: '/aɪm/' },
  "i've": { pos: '縮寫', zh: '我已經（I have）', phonetic: '/aɪv/' },
  "i'll": { pos: '縮寫', zh: '我將會（I will）', phonetic: '/aɪl/' },
  "it's": { pos: '縮寫', zh: '它是（it is）', phonetic: '/ɪts/' },
  "that's": { pos: '縮寫', zh: '那是（that is）', phonetic: '/ðæts/' },
  "there's": { pos: '縮寫', zh: '有（there is）', phonetic: '/ðɛrz/' },
  "here's": { pos: '縮寫', zh: '這是、敬……（here is）', phonetic: '/hɪrz/' },
  "we've": { pos: '縮寫', zh: '我們已經（we have）', phonetic: '/wiːv/' },
  "wasn't": { pos: '縮寫', zh: '當時不在／不是（was not）', phonetic: '/ˈwɑːzənt/' },
  "cause": { pos: 'conj.', zh: '因為（because 的口語縮寫）', phonetic: '/kəz/' },
  "'cause": { pos: 'conj.', zh: '因為（because 的口語縮寫）', phonetic: '/kəz/' },
  "wanna": { pos: 'v. 口語', zh: '想要（want to）', phonetic: '/ˈwɑːnə/' },
  "gon'": { pos: 'v. 口語', zh: '將會（going to）', phonetic: '/ɡɑːn/' },
  "ya": { pos: 'pron. 口語', zh: '你（you 的口語發音）', phonetic: '/jə/' },
  "'cross": { pos: 'prep.', zh: '穿過、越過（across）', phonetic: '/krɔːs/' }
};

function getDictCache() {
  try {
    return JSON.parse(localStorage.getItem(SITE_CONFIG.dictCacheKey) || '{}');
  } catch {
    return {};
  }
}

function saveDictCache(wordKey, entry) {
  try {
    const cache = getDictCache();
    cache[wordKey] = entry;
    localStorage.setItem(SITE_CONFIG.dictCacheKey, JSON.stringify(cache));
  } catch {
    // 忽略儲存空間限制
  }
}

export function normalizeWordKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/^[^a-z']+|[^a-z']+$/g, '');
}

// 取得某單字的重點字資料（支援大小寫與去除標點）
export function findSongVocab(vocabMap, rawWord) {
  if (!vocabMap) return null;
  const key = normalizeWordKey(rawWord);
  if (vocabMap[key]) return { key, ...vocabMap[key] };
  const stripped = key.replace(/^'+|'+$/g, '');
  if (vocabMap[stripped]) return { key: stripped, ...vocabMap[stripped] };
  return null;
}

// 將英文歌詞斷詞為可點擊底線單字（或克漏字輸入格）
export function renderLyricTokens(enText, vocabMap, options = {}) {
  const { clozeMode = false, showFirstLetter = true, lineIdx = 0 } = options;
  // 匹配英文單字（含內部撇號與連字號，如 you're, New Year's, 'cross）
  const regex = /([A-Za-z][A-Za-z'-]*[A-Za-z]|[A-Za-z]|'[A-Za-z]+)/g;
  let result = '';
  let lastIndex = 0;
  let tokenIdx = 0;

  for (const match of enText.matchAll(regex)) {
    const word = match[0];
    const start = match.index;
    result += escapeHtml(enText.slice(lastIndex, start));
    lastIndex = start + word.length;

    const vocabInfo = findSongVocab(vocabMap, word);
    const isKey = Boolean(vocabInfo);

    if (clozeMode && isKey) {
      const hint = showFirstLetter ? `${word[0]}${'_'.repeat(Math.max(2, word.length - 1))}` : '______';
      const inputWidth = Math.min(148, Math.max(66, word.length * 11 + 18));
      result += `<span class="cloze-slot"><input type="text" class="cloze-input" style="width:${inputWidth}px" data-answer="${escapeHtml(word)}" data-line="${lineIdx}" data-token="${tokenIdx}" placeholder="${escapeHtml(hint)}" autocomplete="off" spellcheck="false" /></span>`;
    } else {
      result += `<span class="lyric-word ${isKey ? 'vocab-key' : ''}" data-word="${escapeHtml(word)}" role="button" tabindex="0" title="點擊查詢單字">${escapeHtml(word)}</span>`;
    }
    tokenIdx += 1;
  }

  result += escapeHtml(enText.slice(lastIndex));
  return result;
}

// 語音發音：優先真人 MP3，無則使用瀏覽器 Web Speech API (en-US)
export function speakWord(word, audioUrl) {
  if (audioUrl) {
    const audio = new Audio(audioUrl);
    audio.play().catch(() => speakWithTTS(word));
    return;
  }
  speakWithTTS(word);
}

function speakWithTTS(word) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(word);
  utter.lang = 'en-US';
  utter.rate = 0.92;
  window.speechSynthesis.speak(utter);
}

// 彈跳字典控制器
export class DictionaryPopover {
  constructor({ onBeforeOpen } = {}) {
    this.onBeforeOpen = onBeforeOpen;
    this.vocabMap = {};
    this.currentAudioUrl = '';
    this.currentWord = '';
    this.el = this.createEl();
    this.bindGlobalEvents();
  }

  setSongVocab(vocabMap) {
    this.vocabMap = vocabMap || {};
  }

  createEl() {
    let el = document.getElementById('dict-popover');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'dict-popover';
    el.className = 'dict-popover';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '單字字典視窗');
    el.innerHTML = `
      <div class="dict-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="dict-word" id="dict-word"></span>
            <span class="badge badge-amber" id="dict-key-badge" style="display:none;">⭐ 必考重點字</span>
          </div>
          <div class="dict-phonetic" id="dict-phonetic"></div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button class="dict-audio-btn" id="dict-audio-btn" title="聽發音">🔊 發音</button>
          <button class="modal-close" id="dict-close-btn" aria-label="關閉">×</button>
        </div>
      </div>
      <div class="dict-body" id="dict-body"></div>
      <div class="dict-footer">
        <span id="dict-source">即時字典</span>
        <a id="dict-ext-link" href="#" target="_blank" rel="noopener" style="color:var(--accent-sky);">劍橋字典 ↗</a>
      </div>
    `;
    document.body.appendChild(el);

    el.querySelector('#dict-close-btn').addEventListener('click', () => this.close());
    el.querySelector('#dict-audio-btn').addEventListener('click', () => {
      speakWord(this.currentWord, this.currentAudioUrl);
    });
    return el;
  }

  bindGlobalEvents() {
    document.addEventListener('click', (e) => {
      if (!this.el.classList.contains('open')) return;
      if (this.el.contains(e.target)) return;
      if (e.target.closest('.lyric-word')) return;
      this.close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  close() {
    this.el.classList.remove('open');
  }

  positionNear(anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const popWidth = 320;
    const popHeight = 230;
    const margin = 12;

    let left = rect.left - popWidth - 14;
    if (left < margin) {
      left = Math.min(window.innerWidth - popWidth - margin, Math.max(margin, rect.left));
    }
    let top = rect.top - 10;
    if (top + popHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - popHeight - margin);
    }
    if (top < 68) top = 68;

    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  async openForWord(rawWord, anchorEl) {
    if (this.onBeforeOpen) this.onBeforeOpen();

    const cleanKey = normalizeWordKey(rawWord);
    const lookupWord = cleanKey.replace(/^'+|'+$/g, '') || rawWord;
    this.currentWord = lookupWord;
    this.currentAudioUrl = '';

    const wordEl = this.el.querySelector('#dict-word');
    const phoneticEl = this.el.querySelector('#dict-phonetic');
    const keyBadge = this.el.querySelector('#dict-key-badge');
    const bodyEl = this.el.querySelector('#dict-body');
    const sourceEl = this.el.querySelector('#dict-source');
    const extLink = this.el.querySelector('#dict-ext-link');

    wordEl.textContent = rawWord;
    phoneticEl.textContent = '';
    extLink.href = `https://dictionary.cambridge.org/zht/%E8%A9%9E%E5%85%B8/%E8%8B%B1%E8%AA%9E-%E6%BC%A2%E8%AA%9E-%E7%B9%81%E9%AB%94/${encodeURIComponent(lookupWord)}`;

    const songVocab = findSongVocab(this.vocabMap, rawWord);
    keyBadge.style.display = songVocab ? 'inline-flex' : 'none';

    this.positionNear(anchorEl);
    this.el.classList.add('open');

    // 先呈現教師重點字（若有），同時非同步載入音標與詳細英文釋義
    if (songVocab) {
      phoneticEl.textContent = songVocab.phonetic || '';
      bodyEl.innerHTML = `
        <div>
          ${songVocab.pos ? `<span class="dict-pos">${escapeHtml(songVocab.pos)}</span>` : ''}
          <span class="dict-zh-main">${escapeHtml(songVocab.zh)}</span>
        </div>
        <div class="dict-en-def" id="dict-extra-en" style="color:var(--text-muted);">載入音標與英文釋義中...</div>
      `;
      sourceEl.textContent = '老師標記重點字';
    } else if (BUILTIN_COMMON[cleanKey]) {
      const b = BUILTIN_COMMON[cleanKey];
      phoneticEl.textContent = b.phonetic || '';
      bodyEl.innerHTML = `
        <div>
          <span class="dict-pos">${escapeHtml(b.pos)}</span>
          <span class="dict-zh-main">${escapeHtml(b.zh)}</span>
        </div>
      `;
      sourceEl.textContent = '內建常用歌詞字典';
      return;
    } else {
      bodyEl.innerHTML = `<div style="color:var(--text-secondary);">🔍 查詢「${escapeHtml(lookupWord)}」中...</div>`;
      sourceEl.textContent = '線上即時查詢';
    }

    const entry = await this.fetchDictionaryEntry(lookupWord);
    // 確保使用者沒有在查詢期間切換到別的單字
    if (this.currentWord !== lookupWord) return;

    if (entry.audio) this.currentAudioUrl = entry.audio;
    if (entry.phonetic && !phoneticEl.textContent) {
      phoneticEl.textContent = entry.phonetic;
    }

    if (songVocab) {
      const extraEl = this.el.querySelector('#dict-extra-en');
      if (extraEl) {
        extraEl.textContent = entry.enDef ? entry.enDef : '';
        extraEl.style.display = entry.enDef ? 'block' : 'none';
      }
      return;
    }

    const posHtml = entry.pos ? `<span class="dict-pos">${escapeHtml(entry.pos)}</span>` : '';
    const zhHtml = entry.zh
      ? `<span class="dict-zh-main">${escapeHtml(entry.zh)}</span>`
      : `<span style="color:var(--text-secondary);">暫無中文釋義，可點擊右下角開啟劍橋字典</span>`;
    const enHtml = entry.enDef
      ? `<div class="dict-en-def">${escapeHtml(entry.enDef)}</div>`
      : '';

    bodyEl.innerHTML = `<div>${posHtml}${zhHtml}</div>${enHtml}`;
    sourceEl.textContent = entry.fromCache ? '快取字典' : 'Free Dictionary + 繁中釋義';
  }

  async fetchDictionaryEntry(word) {
    const key = word.toLowerCase();
    const cache = getDictCache();
    if (cache[key]) {
      return { ...cache[key], fromCache: true };
    }

    const result = { phonetic: '', audio: '', pos: '', enDef: '', zh: '' };

    // 平行查詢：Free Dictionary API（音標、發音、詞性、英解）＋ MyMemory（繁中翻譯）
    const dictPromise = fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const zhPromise = fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(key)}&langpair=en|zh-TW`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const [dictData, zhData] = await Promise.all([dictPromise, zhPromise]);

    if (Array.isArray(dictData) && dictData[0]) {
      const item = dictData[0];
      result.phonetic =
        item.phonetic ||
        (item.phonetics || []).find((p) => p.text)?.text ||
        '';
      result.audio =
        (item.phonetics || []).find((p) => p.audio && p.audio.includes('-us'))?.audio ||
        (item.phonetics || []).find((p) => p.audio)?.audio ||
        '';
      const firstMeaning = (item.meanings || [])[0];
      if (firstMeaning) {
        result.pos = firstMeaning.partOfSpeech || '';
        result.enDef = firstMeaning.definitions?.[0]?.definition || '';
      }
    }

    if (zhData?.responseData?.translatedText) {
      const t = zhData.responseData.translatedText.trim();
      if (t.toLowerCase() !== key) {
        result.zh = t;
      }
    }

    if (result.zh || result.enDef) {
      saveDictCache(key, result);
    }
    return result;
  }
}
