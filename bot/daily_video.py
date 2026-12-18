#!/usr/bin/env python3
"""Воскресное видео для черновика: картинка дня в формате 9:16 (720×1280),
медленное приближение (Ken Burns), мягкое мерцание света и музыка из assets/music/.
Выход: MP4 H.264 yuv420p + AAC, faststart, 18–20 с.
"""
import json, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MUSIC = ROOT / "assets/music"
W, H, FPS = 720, 1280, 30
DUR = 20.0


def tracks():
    return sorted(MUSIC.glob("track-*.mp3"))


def pick_track(history):
    """Следующий трек по кругу: после последнего использованного в истории."""
    ts = tracks()
    if not ts:
        raise RuntimeError("нет треков в assets/music")
    names = [t.name for t in ts]
    used = [h.get("track") for h in history if h.get("track") in names]
    idx = (names.index(used[-1]) + 1) % len(names) if used else 0
    return ts[idx]


def frame_9x16(image_path, out_png):
    """Кладёт картинку 4:5 на размытый фон из неё же, холст 720×1280 (рендер в 2× для плавного зума)."""
    from PIL import Image, ImageEnhance, ImageFilter, ImageOps
    src = Image.open(image_path).convert("RGB")
    cw, ch = W * 2, H * 2
    bg = ImageOps.fit(src, (cw, ch), Image.LANCZOS).filter(ImageFilter.GaussianBlur(60))
    bg = ImageEnhance.Brightness(bg).enhance(0.55)
    fg_w = cw
    fg = src.resize((fg_w, int(src.height * fg_w / src.width)), Image.LANCZOS)
    bg.paste(fg, (0, (ch - fg.height) // 2))
    bg.save(out_png)
    return out_png


def shimmer_png(out_png):
    """Диагональная мягкая световая полоса (золотисто-белая), шире кадра."""
    from PIL import Image
    sw, sh = W * 2, H
    img = Image.new("RGBA", (sw, sh), (255, 255, 255, 0))
    px = img.load()
    band = sw * 0.16
    for x in range(sw):
        # центр полосы смещается по вертикали — диагональ
        for y in range(0, sh, 4):
            cx = sw * 0.5 + (y - sh / 2) * 0.35
            d = abs(x - cx) / band
            a = int(70 * max(0.0, 1 - d) ** 2) if d < 1 else 0
            if a:
                for yy in range(y, min(sh, y + 4)):
                    px[x, yy] = (255, 236, 200, a)
    img.save(out_png)
    return out_png


def make_video(image_path, music_path, out_path, duration=DUR):
    out_path = Path(out_path)
    tmp = out_path.parent
    tmp.mkdir(parents=True, exist_ok=True)
    base = frame_9x16(image_path, tmp / (out_path.stem + "-base.png"))
    shim = shimmer_png(tmp / (out_path.stem + "-shimmer.png"))
    frames = int(duration * FPS)
    zoom = f"1+0.08*on/{frames}"
    vf = (
        f"[0:v]zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={FPS}[bg];"
        f"[2:v]format=rgba,colorchannelmixer=aa=0.9[sh];"
        f"[bg][sh]overlay=x='-w/2+(W+w)*mod(t/{duration / 2:.3f},1)':y=0:shortest=1:format=auto,"
        f"fade=t=in:st=0:d=1,fade=t=out:st={duration - 1.2}:d=1.2,format=yuv420p[v]"
    )
    af = f"[1:a]atrim=0:{duration},afade=t=in:st=0:d=1.2,afade=t=out:st={duration - 2.5}:d=2.5[a]"
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
           "-loop", "1", "-i", str(base),
           "-i", str(music_path),
           "-loop", "1", "-i", str(shim),
           "-filter_complex", vf + ";" + af,
           "-map", "[v]", "-map", "[a]",
           "-t", f"{duration}",
           "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p", "-r", str(FPS),
           "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
           "-movflags", "+faststart", str(out_path)]
    subprocess.run(cmd, check=True)
    return out_path


def probe(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                   "format=duration,size:stream=codec_type,codec_name,width,height,pix_fmt",
                                   "-of", "json", str(path)])
    return json.loads(out)
