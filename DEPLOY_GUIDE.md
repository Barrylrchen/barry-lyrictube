# Barry's LyricTube — 5 分鐘上架 GitHub Pages 與教學使用指南

本網站為**零編譯純靜態架構**，只要上傳到 GitHub 並開啟 GitHub Pages，全校學生馬上就能掃描每首歌的專屬 QR Code 在家練習！

---

## 一、快速上架到 GitHub Pages（讓學生馬上可用）

1. 登入 [GitHub](https://github.com/)，點右上角 `+` → **New repository**。
2. 命名（例如 `barry-lyrictube`），選擇 **Public**，點 **Create repository**。
3. 將本資料夾的檔案（`index.html`、`song.html`、`teacher.html`、`css/`、`js/`、`songs/`、`.github/`）推送到該 Repository（或直接在 GitHub 網頁點 **Add file → Upload files** 拖曳上傳）。
4. 進入該 Repository 的 **Settings → Pages**：
   - **Build and deployment → Source** 選擇 **GitHub Actions**（本專案已內建 `.github/workflows/pages.yml`），或選擇 **Deploy from a branch (`main` / `root`)**。
5. 等待約 1 分鐘，頁面頂端會出現您的正式網址，例如：
   `https://<您的GitHub帳號>.github.io/barry-lyrictube/`

> **每首歌的獨立網址範例**：
> - Santa Tell Me：`https://<您的帳號>.github.io/barry-lyrictube/song.html?id=santa-tell-me`
> - Memories：`https://<您的帳號>.github.io/barry-lyrictube/song.html?id=memories`
>
> 開啟網頁後，直接點任一首歌的 **「📱 QR Code」** 按鈕，即可下載附帶歌名的印刷級 PNG 圖檔貼到考卷或學習單！

---

## 二、老師如何新增或修改歌曲？

1. 在網站首頁右上角點 **「🔐 教師工作台」**，輸入通行碼 **`0611`**（如需修改密碼，可編輯 `js/config.js` 內的 `teacherPasscode`）。
2. 在左側填入歌名、歌手與 YouTube 網址，並選擇下列任一方式匯入雙語歌詞：
   - **匯入 Word (`.docx`)**：直接拖曳您的中英對照 Word 檔，系統會自動解析中英行並展開 `(Chorus)` 重複段落。
   - **搜尋雙字幕**：點 **「優先抓取 YouTube 官方英／中字幕」**（部署在 Vercel 時可線上直抓），或點 **「搜尋 LRCLIB 時間軸歌詞」**＋**「自動補上繁中翻譯初稿」**。
   - **Windows 本機抓取 YouTube 官方字幕**：
     ```powershell
     pip install youtube-transcript-api
     python scripts/fetch_youtube_subs.py "https://www.youtube.com/watch?v=影片ID" "歌名" "歌手"
     ```
     產生的 `.json` 檔直接拖曳進教師工作台即可微調！
3. 點 **「⏱️ 空白鍵打點對時」** 邊聽歌邊按空白鍵對齊時間，或用 **整體平移 ±0.5 秒** 微調。
4. 點 **「⭐ 標記必考重點字」** 勾選要考的單字（這些字在學生端會有醒目琥珀色底線，並自動成為克漏字測驗題目）。
5. 點 **「👁️ 暫存並預覽學生頁」** 確認無誤後，依序點：
   - **「⬇️ 下載歌曲 JSON」** → 放到 `songs/` 資料夾
   - **「⬇️ 下載更新目錄檔」** → 覆蓋 `songs/catalog.json`
   推送到 GitHub 後，1 分鐘內全班學生就看得到新歌！
