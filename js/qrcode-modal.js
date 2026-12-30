// QR Code 產生與下載模組（附帶歌名標題，可直接貼上考卷與學習單）
import { escapeHtml } from './config.js';

let modalInitialized = false;
let currentDownloadCanvas = null;
let currentFileName = 'song-qrcode.png';

export function showToast(message) {
  let toast = document.getElementById('global-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'global-toast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function ensureQrModal() {
  if (modalInitialized) return;
  modalInitialized = true;

  const backdrop = document.createElement('div');
  backdrop.id = 'qr-modal-backdrop';
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="qr-modal-title">
      <div class="modal-header">
        <h3 class="modal-title" id="qr-modal-title">📱 學生練習專屬 QR Code</h3>
        <button class="modal-close" id="qr-modal-close" aria-label="關閉">×</button>
      </div>
      <div id="qr-song-meta" style="font-size:0.88rem;color:var(--text-secondary);"></div>
      <div class="qr-preview-box">
        <canvas id="qr-canvas"></canvas>
        <div id="qr-caption" style="font-size:0.86rem;font-weight:700;text-align:center;"></div>
      </div>
      <div class="qr-url-row">
        <input type="text" id="qr-url-input" class="qr-url-input" readonly />
        <button class="btn btn-sm" id="qr-copy-btn">複製網址</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:14px;">
        <button class="btn btn-primary" style="flex:1;" id="qr-download-btn">⬇️ 下載考卷用 PNG 圖檔</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const close = () => backdrop.classList.remove('open');
  backdrop.querySelector('#qr-modal-close').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  backdrop.querySelector('#qr-copy-btn').addEventListener('click', async () => {
    const val = backdrop.querySelector('#qr-url-input').value;
    try {
      await navigator.clipboard.writeText(val);
      showToast('已複製歌曲練習網址！');
    } catch {
      backdrop.querySelector('#qr-url-input').select();
      document.execCommand('copy');
      showToast('已複製歌曲練習網址！');
    }
  });

  backdrop.querySelector('#qr-download-btn').addEventListener('click', () => {
    if (!currentDownloadCanvas) return;
    const link = document.createElement('a');
    link.download = currentFileName;
    link.href = currentDownloadCanvas.toDataURL('image/png');
    link.click();
    showToast('已下載 QR Code PNG 圖檔！');
  });
}

const QR_CDN_FALLBACKS = [
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'
];

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function ensureQrLibrary() {
  if (typeof window.qrcode === 'function' || (window.QRCode && window.QRCode.toCanvas)) {
    return true;
  }
  for (const src of QR_CDN_FALLBACKS) {
    try {
      await loadScript(src);
      if (typeof window.qrcode === 'function') return true;
    } catch {
      // 嘗試下一個備援 CDN
    }
  }
  return false;
}

async function renderQrMatrixCanvas(url, size = 260) {
  const qrTemp = document.createElement('canvas');
  qrTemp.width = size;
  qrTemp.height = size;

  if (typeof window.qrcode === 'function') {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 2;
    const cell = Math.max(2, Math.floor(size / (count + quiet * 2)));
    const gridPx = count * cell;
    const offset = Math.floor((size - gridPx) / 2);

    const qctx = qrTemp.getContext('2d');
    qctx.fillStyle = '#ffffff';
    qctx.fillRect(0, 0, size, size);
    qctx.fillStyle = '#0f172a';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          qctx.fillRect(offset + c * cell, offset + r * cell, cell, cell);
        }
      }
    }
    return qrTemp;
  }

  if (window.QRCode && window.QRCode.toCanvas) {
    await window.QRCode.toCanvas(qrTemp, url, {
      width: size,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    return qrTemp;
  }

  // 最終備援：使用公開 QR Code 圖片 API
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('QR image fallback failed'));
    image.src = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=8&data=${encodeURIComponent(url)}`;
  });
  const qctx = qrTemp.getContext('2d');
  qctx.fillStyle = '#ffffff';
  qctx.fillRect(0, 0, size, size);
  qctx.drawImage(img, 0, 0, size, size);
  return qrTemp;
}

export async function openQrModal({ title, artist, url, slug }) {
  ensureQrModal();
  const backdrop = document.getElementById('qr-modal-backdrop');
  const meta = document.getElementById('qr-song-meta');
  const caption = document.getElementById('qr-caption');
  const urlInput = document.getElementById('qr-url-input');
  const canvas = document.getElementById('qr-canvas');

  const label = artist ? `${artist} - ${title}` : title;
  meta.innerHTML = `掃描即可直接進入 <strong>${escapeHtml(label)}</strong> 專屬聽力練習頁`;
  caption.textContent = label;
  urlInput.value = url;
  currentFileName = `${slug || 'song'}-qrcode.png`;
  backdrop.classList.add('open');

  // 繪製含文字標題的印刷用高清 QR Code Canvas
  try {
    await ensureQrLibrary();
    const qrTemp = await renderQrMatrixCanvas(url, 260);

    const width = 300;
    const height = 356;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(qrTemp, (width - 260) / 2, 16);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    const shortTitle = title.length > 26 ? title.slice(0, 25) + '…' : title;
    ctx.fillText(shortTitle, width / 2, 302);

    ctx.fillStyle = '#475569';
    ctx.font = '13px "Noto Sans TC", sans-serif';
    ctx.fillText(artist || "Barry's LyricTube", width / 2, 325);

    ctx.fillStyle = '#2563eb';
    ctx.font = '11px "Noto Sans TC", sans-serif';
    ctx.fillText('掃碼聽歌練英聽・點擊單字即時查字典', width / 2, 345);

    currentDownloadCanvas = canvas;
  } catch {
    // 備援：若完全離線且無法載入任何 QR 來源，顯示提示
    const ctx = canvas.getContext('2d');
    canvas.width = 260;
    canvas.height = 120;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 260, 120);
    ctx.fillStyle = '#334155';
    ctx.font = '13px sans-serif';
    ctx.fillText('QR 函式庫載入失敗，請確認網路連線', 20, 64);
    currentDownloadCanvas = canvas;
  }
}
