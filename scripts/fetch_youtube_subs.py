"""
Windows 本機輔助腳本：優先抓取 YouTube 官方英/繁中字幕並轉存成 Barry's LyricTube 歌曲 JSON 檔。
使用方式：
  pip install youtube-transcript-api
  python scripts/fetch_youtube_subs.py "https://www.youtube.com/watch?v=nlR0MkrRklg" "Santa Tell Me" "Ariana Grande"
"""
import json
import re
import sys
from pathlib import Path


def extract_video_id(url_or_id: str) -> str:
    s = url_or_id.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", s):
        return s
    m = re.search(r"(?:v=|youtu\.be/|embed/|shorts/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else ""


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "new-song"


def main():
    if len(sys.argv) < 2:
        print("用法：python scripts/fetch_youtube_subs.py <YouTube網址或ID> [歌名] [歌手]")
        sys.exit(1)

    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except ImportError:
        print("請先安裝套件：pip install youtube-transcript-api")
        sys.exit(1)

    video_id = extract_video_id(sys.argv[1])
    if not video_id:
        print("錯誤：無法解析 YouTube 影片 ID")
        sys.exit(1)

    title = sys.argv[2] if len(sys.argv) >= 3 else video_id
    artist = sys.argv[3] if len(sys.argv) >= 4 else ""
    slug = slugify(title)

    transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
    en_lines = []
    zh_lines = []

    for lang in ["en", "en-US", "en-GB"]:
        try:
            en_lines = transcript_list.find_transcript([lang]).fetch()
            break
        except Exception:
            pass

    if not en_lines:
        print("此影片找不到英文字幕。")
        sys.exit(1)

    for lang in ["zh-Hant", "zh-TW", "zh-HK", "zh-Hans", "zh"]:
        try:
            zh_lines = transcript_list.find_transcript([lang]).fetch()
            break
        except Exception:
            pass

    lyrics = []
    for item in en_lines:
        start = round(float(item["start"]), 2)
        end = round(start + float(item.get("duration", 3.0)), 2)
        en_text = " ".join(str(item["text"]).split())
        zh_text = ""
        for z in zh_lines:
            if abs(float(z["start"]) - start) <= 1.8:
                zh_text = " ".join(str(z["text"]).split())
                break
        lyrics.append({"start": start, "end": end, "en": en_text, "zh": zh_text, "section": ""})

    song_data = {
        "id": slug,
        "title": title,
        "artist": artist,
        "youtubeId": video_id,
        "category": "exam",
        "offset": 0,
        "vocab": {},
        "lyrics": lyrics,
    }

    out_path = Path("songs") / f"{slug}.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(song_data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"成功匯出 {len(lyrics)} 句官方字幕至：{out_path}")
    print("您現在可以將此 JSON 檔拖曳進『教師工作台』微調翻譯與標記必考重點字！")


if __name__ == "__main__":
    main()
