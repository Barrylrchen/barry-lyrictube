// Vercel Serverless Function (選用)：部署至 Vercel 免費版時，優先抓取 YouTube 官方英/繁中字幕
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const videoId = String(req.query.v || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: '無效的 YouTube 影片 ID' });
  }

  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: { 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8' }
    });
    const html = await watchRes.text();
    const match = html.match(/"captionTracks":(\[.*?\])/);
    if (!match) {
      return res.status(404).json({ error: '此影片未提供公開官方字幕' });
    }

    const tracks = JSON.parse(match[1]);
    const enTrack =
      tracks.find((t) => t.languageCode === 'en' && !t.kind) ||
      tracks.find((t) => (t.languageCode || '').startsWith('en'));
    const zhTrack =
      tracks.find((t) => t.languageCode === 'zh-Hant' || t.languageCode === 'zh-TW') ||
      tracks.find((t) => (t.languageCode || '').startsWith('zh'));

    if (!enTrack) {
      return res.status(404).json({ error: '此影片無英文字幕軌' });
    }

    const parseJson3 = async (baseUrl) => {
      const r = await fetch(`${baseUrl}&fmt=json3`);
      const data = await r.json();
      return (data.events || [])
        .filter((e) => Array.isArray(e.segs) && typeof e.tStartMs === 'number')
        .map((e) => ({
          start: Number((e.tStartMs / 1000).toFixed(2)),
          end: Number(((e.tStartMs + (e.dDurationMs || 3000)) / 1000).toFixed(2)),
          text: e.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim()
        }))
        .filter((e) => e.text);
    };

    const enLines = await parseJson3(enTrack.baseUrl);
    const zhLines = zhTrack ? await parseJson3(zhTrack.baseUrl) : [];

    const lyrics = enLines.map((enItem) => {
      let zh = '';
      if (zhLines.length) {
        const nearest = zhLines.find((z) => Math.abs(z.start - enItem.start) <= 1.8);
        if (nearest) zh = nearest.text;
      }
      return { start: enItem.start, end: enItem.end, en: enItem.text, zh, section: '' };
    });

    return res.status(200).json({ videoId, hasZh: zhLines.length > 0, lyrics });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
