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
  if (typeof window.QRCode !== 'undefined' && window.QRCode.toCanvas) {
    const qrTemp = document.createElement('canvas');
    await window.QRCode.toCanvas(qrTemp, url, {
      width: 260,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' }
    });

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
  } else {
    // 備援：若離線未載入 QRCode library，顯示提示
    const ctx = canvas.getContext('2d');
    canvas.width = 260;
    canvas.height = 120;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 260, 120);
    ctx.fillStyle = '#334155';
    ctx.font = '13px sans-serif';
    ctx.fillText('QR 函式庫載入中，請確認網路連線', 20, 64);
    currentDownloadCanvas = canvas;
  }
}
