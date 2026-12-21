import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";

const FPS = 30;
/** her görsel ~1,6 sn, geçiş 0,35 sn → 8 görselde ~10 sn (Etsy: 5–15 sn) */
const SEG = 1.6;
const FADE = 0.35;
const SIZE = 1080;

/** Mockuplardan sessiz, kare, hafif yakınlaşmalı ve geçişli MP4 slayt */
export async function makeSlideshow(images: Buffer[]): Promise<{ mp4: Buffer; seconds: number }> {
  if (!ffmpegPath) throw new Error("ffmpeg bulunamadı");
  const imgs = images.slice(0, 9);
  if (imgs.length < 3) throw new Error("Video için en az 3 mockup gerekli");
  const dir = await mkdtemp(join(tmpdir(), "ss-"));
  try {
    const frames = Math.round(SEG * FPS);
    const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
    for (let i = 0; i < imgs.length; i++) {
      const p = join(dir, `m${i}.jpg`);
      await writeFile(p, imgs[i]);
      args.push("-i", p);
    }
    let f = "";
    imgs.forEach((_, i) => {
      const z = i % 2 === 0 ? `1+0.06*on/${frames}` : `1.06-0.06*on/${frames}`;
      f += `[${i}:v]scale=2160:2160:force_original_aspect_ratio=increase,crop=2160:2160,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${SIZE}x${SIZE}:fps=${FPS},setsar=1,format=yuv420p[v${i}];`;
    });
    let prev = "v0";
    for (let i = 1; i < imgs.length; i++) {
      const off = Math.round(i * (SEG - FADE) * 1000) / 1000;
      f += `[${prev}][v${i}]xfade=transition=fade:duration=${FADE}:offset=${off}[x${i}];`;
      prev = `x${i}`;
    }
    f = f.replace(/;$/, "");
    const out = join(dir, "out.mp4");
    args.push("-filter_complex", f, "-map", `[${prev}]`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", out);
    await new Promise<void>((res, rej) =>
      execFile(ffmpegPath as string, args, { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 }, (err, _o, se) => (err ? rej(new Error(String(se || err.message).slice(0, 300))) : res())),
    );
    const mp4 = await readFile(out);
    const seconds = Math.round((imgs.length * SEG - (imgs.length - 1) * FADE) * 10) / 10;
    return { mp4, seconds };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}
