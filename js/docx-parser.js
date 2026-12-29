// 解析老師的 Word (.docx)、純文字中英對照歌詞、LRC 與 SRT 字幕檔

function hasChinese(text) {
  return /[\u4e00-\u9fff]/.test(text);
}

function hasEnglish(text) {
  return /[A-Za-z]/.test(text);
}

// 解析中英交替純文字（完全相容老師工作區裡的 .docx 格式，含 [Chorus] 與自動展開 (Chorus)）
export function parseBilingualText(rawText) {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let detectedArtist = '';
  let detectedTitle = '';
  const sections = {}; // 紀錄各段落以便展開 (Chorus)
  const lyrics = [];
  let currentSection = '';
  let pendingSectionTag = '';

  let i = 0;
  // 偵測第一行是否為 "Artist -- Title" 或 "Artist - Title"
  if (rawLines.length > 0 && /--|–| - /.test(rawLines[0]) && !rawLines[0].startsWith('[')) {
    const parts = rawLines[0].split(/\s*(?:--|–|-)\s*/);
    if (parts.length >= 2) {
      detectedArtist = parts[0].trim();
      detectedTitle = parts.slice(1).join(' - ').trim();
      i = 1;
    }
  }

  while (i < rawLines.length) {
    const line = rawLines[i];

    // 略過頁尾來源備註（例如 "Ariana Grande - Santa Tell Me (singsangsong)"）
    if (i === rawLines.length - 1 && detectedTitle && line.toLowerCase().includes(detectedTitle.toLowerCase())) {
      break;
    }

    // 段落標題 [Chorus], [Verse 1], [Pre-Chorus], [Bridge], [Outro]
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      pendingSectionTag = currentSection;
      if (!sections[currentSection.toLowerCase()]) {
        sections[currentSection.toLowerCase()] = [];
      }
      i += 1;
      continue;
    }

    // 重複段落標記 (Chorus)
    const repeatMatch = line.match(/^\(([^)]+)\)$/);
    if (repeatMatch) {
      const refName = repeatMatch[1].trim();
      const refLines = sections[refName.toLowerCase()];
      if (refLines && refLines.length) {
        refLines.forEach((item, idx) => {
          lyrics.push({
            start: 0,
            en: item.en,
            zh: item.zh,
            section: idx === 0 ? refName : ''
          });
        });
      }
      i += 1;
      continue;
    }

    // 一般中英配對：若本行有英文，檢查下一行是否為純中文翻譯
    if (hasEnglish(line)) {
      let zh = '';
      if (i + 1 < rawLines.length) {
        const nextLine = rawLines[i + 1];
        const isNextSection = /^\[[^\]]+\]$/.test(nextLine) || /^\([^)]+\)$/.test(nextLine);
        if (!isNextSection && hasChinese(nextLine)) {
          zh = nextLine;
          i += 1;
        }
      }
      const entry = {
        start: 0,
        en: line,
        zh,
        section: pendingSectionTag
      };
      pendingSectionTag = '';
      lyrics.push(entry);
      if (currentSection) {
        sections[currentSection.toLowerCase()].push({ en: entry.en, zh: entry.zh });
      }
    } else if (hasChinese(line) && lyrics.length > 0 && !lyrics[lyrics.length - 1].zh) {
      lyrics[lyrics.length - 1].zh = line;
    }

    i += 1;
  }

  return {
    artist: detectedArtist,
    title: detectedTitle,
    lyrics
  };
}

// 解析 LRC 字幕
export function parseLrcText(lrcText) {
  const lines = lrcText.replace(/\r\n/g, '\n').split('\n');
  const parsed = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of lines) {
    const matches = [...raw.matchAll(timeRegex)];
    if (!matches.length) continue;
    const text = raw.replace(timeRegex, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
      const start = Number((min * 60 + sec + Number(msStr) / 1000).toFixed(2));
      parsed.push({ start, en: text, zh: '', section: '' });
    }
  }

  parsed.sort((a, b) => a.start - b.start);
  return parsed;
}

// 解析 SRT 字幕（支援單語或中英兩行雙語 SRT）
export function parseSrtText(srtText) {
  const blocks = srtText.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/);
  const result = [];

  const toSec = (t) => {
    const m = t.trim().match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
    if (!m) return 0;
    return Number((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000).toFixed(2));
  };

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const [startStr, endStr] = lines[timeIdx].split('-->');
    const textLines = lines.slice(timeIdx + 1);
    if (!textLines.length) continue;

    let en = '';
    let zh = '';
    for (const tl of textLines) {
      if (hasChinese(tl) && !hasEnglish(tl)) {
        zh = zh ? `${zh} ${tl}` : tl;
      } else if (!en) {
        en = tl;
      } else if (hasChinese(tl)) {
        zh = zh ? `${zh} ${tl}` : tl;
      } else {
        en = `${en} ${tl}`;
      }
    }

    result.push({
      start: toSec(startStr),
      end: toSec(endStr),
      en: en || textLines[0],
      zh,
      section: ''
    });
  }

  return result;
}

// 瀏覽器端解析 .docx 檔案（使用 mammoth.browser.min.js）
export async function parseDocxFile(file) {
  if (typeof window.mammoth === 'undefined') {
    throw new Error('Word 解析函式庫尚未載入，請確認網路連線。');
  }
  const arrayBuffer = await file.arrayBuffer();
  const { value } = await window.mammoth.extractRawText({ arrayBuffer });
  return parseBilingualText(value);
}
