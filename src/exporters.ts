// 書き出し：絵コンテシート（画像・PDF）とアニマティクス動画（MP4）。
import { jsPDF } from "jspdf";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { STAGE_H, STAGE_W, cutDuration, describeCamera, flatten, totalDuration, type FlatPanel, type Project } from "./model";
import { drawAnimaticFrame, drawCamArrow, drawPanelLayers, ensureLoaded, makeCanvas, strokeCamRect } from "./render";

// ---------- 絵コンテシート ----------

/** A4 縦・150dpi 相当 */
export const SHEET_W = 1240;
export const SHEET_H = 1754;
const ROWS = 5;
const M = 44;
const HEAD = 130;
const COLS = { cut: 74, pic: 470, action: 256, dialogue: 256, time: 96 };
const ROW_H = Math.round((COLS.pic * STAGE_H) / STAGE_W) + 28;
const FONT = `"Yu Gothic UI", "Yu Gothic", "Meiryo", "Hiragino Sans", sans-serif`;

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > width && line) {
        out.push(line);
        line = ch;
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, size: number) {
  ctx.font = `${size}px ${FONT}`;
  const lh = size * 1.35;
  const lines = wrap(ctx, text, w);
  const max = Math.floor(h / lh);
  lines.slice(0, max).forEach((l, i) => {
    const last = i === max - 1 && lines.length > max;
    ctx.fillText(last ? l.slice(0, Math.max(0, l.length - 1)) + "…" : l, x, y + size + i * lh);
  });
}

export function sheetPageCount(p: Project): number {
  return Math.max(1, Math.ceil(flatten(p).length / ROWS));
}

export function renderSheetPage(p: Project, page: number): HTMLCanvasElement {
  const flat = flatten(p);
  const pages = sheetPageCount(p);
  const c = makeCanvas(SHEET_W, SHEET_H);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  ctx.fillStyle = "#111";
  ctx.textBaseline = "alphabetic";

  // 見出し
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillText(p.title || "無題", M, M + 34);
  ctx.font = `20px ${FONT}`;
  const total = totalDuration(p);
  ctx.textAlign = "right";
  ctx.fillText(`${page + 1} / ${pages}　　全体 ${total.toFixed(1)} 秒`, SHEET_W - M, M + 30);
  ctx.textAlign = "left";

  const x0 = M;
  const y0 = M + HEAD - 50;
  const xs = [x0];
  for (const w of Object.values(COLS)) xs.push(xs[xs.length - 1] + w);
  const tableW = xs[xs.length - 1] - x0;

  // 表の見出し
  const hh = 40;
  ctx.fillStyle = "#ece7dc";
  ctx.fillRect(x0, y0, tableW, hh);
  ctx.fillStyle = "#111";
  ctx.font = `bold 20px ${FONT}`;
  ctx.textAlign = "center";
  ["カット", "画面", "内容・ト書き", "セリフ", "秒"].forEach((t, i) => ctx.fillText(t, (xs[i] + xs[i + 1]) / 2, y0 + 27));
  ctx.textAlign = "left";

  const rows = flat.slice(page * ROWS, page * ROWS + ROWS);
  const ty = y0 + hh;
  rows.forEach((f, r) => drawRow(ctx, p, f, flat, xs, ty + r * ROW_H));

  // 罫線
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 2;
  const bottom = ty + ROWS * ROW_H;
  ctx.strokeRect(x0, y0, tableW, bottom - y0);
  ctx.lineWidth = 1;
  for (let i = 1; i < xs.length - 1; i++) {
    ctx.beginPath();
    ctx.moveTo(xs[i], y0);
    ctx.lineTo(xs[i], bottom);
    ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    const y = ty + r * ROW_H;
    const f = rows[r];
    ctx.beginPath();
    // 同じカットの中は「カット」欄の罫線を引かない
    const sameCut = f && f.panelIndex > 0 && r > 0;
    ctx.moveTo(sameCut ? xs[1] : x0, y);
    ctx.lineTo(xs[xs.length - 1], y);
    ctx.stroke();
  }
  return c;
}

function drawRow(ctx: CanvasRenderingContext2D, p: Project, f: FlatPanel, flat: FlatPanel[], xs: number[], y: number) {
  const pad = 10;
  // カット番号（カットの最初のパネルだけ）。シーンの頭ならシーン名も
  if (f.panelIndex === 0) {
    ctx.fillStyle = "#111";
    ctx.font = `bold 26px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(String(f.cutNumber), (xs[0] + xs[1]) / 2, y + 40);
    if (f.cutIndex === 0) {
      ctx.font = `14px ${FONT}`;
      wrap(ctx, f.scene.name, xs[1] - xs[0] - 8).slice(0, 3).forEach((l, i) => ctx.fillText(l, (xs[0] + xs[1]) / 2, y + 66 + i * 18));
    }
    ctx.textAlign = "left";
  }

  // 画面
  const pw = xs[2] - xs[1] - pad * 2;
  const ph = (pw * STAGE_H) / STAGE_W;
  const px = xs[1] + pad;
  const py = y + (ROW_H - ph) / 2;
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(pw / STAGE_W, ph / STAGE_H);
  ctx.beginPath();
  ctx.rect(0, 0, STAGE_W, STAGE_H);
  ctx.clip();
  drawPanelLayers(ctx, f.panel);
  if (f.panel.camera.enabled) {
    strokeCamRect(ctx, f.panel.camera.start, "#1b7f7e", false, 5, "開始");
    strokeCamRect(ctx, f.panel.camera.end, "#d9472b", true, 5, "終了");
    drawCamArrow(ctx, f.panel.camera.start, f.panel.camera.end, "#d9472b", 5);
  }
  ctx.restore();
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px, py, pw, ph);

  // 内容・ト書き（カメラ指示・切り替えも足す）
  ctx.fillStyle = "#111";
  const extra = [describeCamera(f.panel), f.panel.transition === "fade" && f.index > 0 ? "（F.I. ディゾルブで入る）" : ""].filter(Boolean);
  const action = [f.panel.action, ...extra, f.panel.notes ? `※${f.panel.notes}` : ""].filter(Boolean).join("\n");
  drawText(ctx, action, xs[2] + pad, y + pad, xs[3] - xs[2] - pad * 2, ROW_H - pad * 2, 18);
  drawText(ctx, f.panel.dialogue, xs[3] + pad, y + pad, xs[4] - xs[3] - pad * 2, ROW_H - pad * 2, 18);

  // 秒（パネルの尺。カットの最後のパネルにはカットの合計も）
  ctx.textAlign = "center";
  const cx = (xs[4] + xs[5]) / 2;
  ctx.font = `20px ${FONT}`;
  ctx.fillText(`${f.panel.duration.toFixed(1)}`, cx, y + 34);
  const isLastOfCut = f.panelIndex === f.cut.panels.length - 1;
  if (isLastOfCut && f.cut.panels.length > 1) {
    ctx.font = `bold 18px ${FONT}`;
    ctx.fillText(`計${cutDuration(f.cut).toFixed(1)}`, cx, y + ROW_H - 16);
  }
  ctx.textAlign = "left";
  void flat;
  void p;
}

function canvasToBytes(c: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    c.toBlob(
      async (b) => {
        if (!b) return reject(new Error("画像にできませんでした"));
        resolve(new Uint8Array(await b.arrayBuffer()));
      },
      type,
      quality,
    ),
  );
}

export async function exportSheetPNGs(p: Project): Promise<{ name: string; bytes: Uint8Array; mime: string }[]> {
  await ensureLoaded(p);
  const n = sheetPageCount(p);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ name: `${safeName(p.title)}_sheet_${String(i + 1).padStart(2, "0")}.png`, bytes: await canvasToBytes(renderSheetPage(p, i), "image/png"), mime: "image/png" });
  }
  return out;
}

export async function exportSheetPDF(p: Project): Promise<Uint8Array> {
  await ensureLoaded(p);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const n = sheetPageCount(p);
  for (let i = 0; i < n; i++) {
    if (i) doc.addPage("a4", "portrait");
    const jpg = await canvasToBytes(renderSheetPage(p, i), "image/jpeg", 0.92);
    doc.addImage(jpg, "JPEG", 0, 0, 210, 297);
  }
  doc.setProperties({ title: p.title, creator: "StoryBoard" });
  return new Uint8Array(doc.output("arraybuffer"));
}

export function safeName(s: string): string {
  return (s || "storyboard").replace(/[\\/:*?"<>|]/g, "_").trim() || "storyboard";
}

// ---------- アニマティクス動画 ----------

export type VideoResult = { bytes: Uint8Array; ext: "mp4" | "webm"; codec: string };

const VIDEO_CODECS: { codec: string; muxer: "avc" | "vp9" | "av1" }[] = [
  { codec: "avc1.640028", muxer: "avc" },
  { codec: "avc1.4d0028", muxer: "avc" },
  { codec: "avc1.42001f", muxer: "avc" },
  { codec: "vp09.00.40.08", muxer: "vp9" },
  { codec: "av01.0.08M.08", muxer: "av1" },
];

async function pickVideoCodec(w: number, h: number, fps: number) {
  for (const c of VIDEO_CODECS) {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec: c.codec, width: w, height: h, bitrate: 6_000_000, framerate: fps });
      if (r.supported) return c;
    } catch {
      /* 次を試す */
    }
  }
  return null;
}

async function decodeAudio(src: string): Promise<AudioBuffer | null> {
  try {
    const buf = await (await fetch(src)).arrayBuffer();
    const ac = new OfflineAudioContext(2, 48000, 48000);
    return await ac.decodeAudioData(buf);
  } catch {
    return null;
  }
}

async function pickAudioCodec(sampleRate: number, channels: number) {
  for (const c of [
    { codec: "mp4a.40.2", muxer: "aac" as const },
    { codec: "opus", muxer: "opus" as const },
  ]) {
    try {
      const r = await AudioEncoder.isConfigSupported({ codec: c.codec, sampleRate, numberOfChannels: channels, bitrate: 128_000 });
      if (r.supported) return c;
    } catch {
      /* 次 */
    }
  }
  return null;
}

/**
 * アニマティクスを MP4 にする。WebCodecs で実時間より速く作る。
 * WebCodecs が使えないときは MediaRecorder（実時間・WebM）に切り替える。
 */
export async function exportAnimatic(p: Project, onProgress: (r: number) => void, size = { w: 1280, h: 720 }): Promise<VideoResult> {
  await ensureLoaded(p);
  const flat = flatten(p);
  const total = totalDuration(p);
  const fps = p.fps;
  const frames = Math.max(1, Math.round(total * fps));
  const canvas = makeCanvas(size.w, size.h);
  const ctx = canvas.getContext("2d")!;

  const vc = typeof VideoEncoder !== "undefined" ? await pickVideoCodec(size.w, size.h, fps) : null;
  if (!vc) return exportWithRecorder(p, onProgress, size);

  let audioBuf: AudioBuffer | null = null;
  let ac: Awaited<ReturnType<typeof pickAudioCodec>> = null;
  if (p.audio?.src && typeof AudioEncoder !== "undefined") {
    audioBuf = await decodeAudio(p.audio.src);
    if (audioBuf) ac = await pickAudioCodec(audioBuf.sampleRate, Math.min(2, audioBuf.numberOfChannels));
    if (!ac) audioBuf = null;
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: vc.muxer, width: size.w, height: size.h, frameRate: fps },
    audio: audioBuf && ac ? { codec: ac.muxer, sampleRate: audioBuf.sampleRate, numberOfChannels: Math.min(2, audioBuf.numberOfChannels) } : undefined,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let failure: unknown = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
  enc.configure({ codec: vc.codec, width: size.w, height: size.h, bitrate: 6_000_000, framerate: fps });
  const frameUs = 1_000_000 / fps;
  for (let i = 0; i < frames; i++) {
    if (failure) throw failure;
    drawAnimaticFrame(ctx, flat, i / fps, size.w, size.h);
    const vf = new VideoFrame(canvas, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) });
    enc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
    vf.close();
    if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 1));
    if (i % 6 === 0) {
      onProgress((i / frames) * (audioBuf ? 0.85 : 1));
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await enc.flush();
  enc.close();

  if (audioBuf && ac) await encodeAudio(audioBuf, ac.codec, muxer, p.audio!.offset, total);
  if (failure) throw failure;
  muxer.finalize();
  onProgress(1);
  return { bytes: new Uint8Array(target.buffer), ext: "mp4", codec: vc.codec };
}

/** 音声を動画の長さに合わせて切り出して入れる。offset 秒は「動画の0秒が音声の何秒目か」 */
async function encodeAudio(buf: AudioBuffer, codec: string, muxer: Muxer<ArrayBufferTarget>, offset: number, total: number) {
  const ch = Math.min(2, buf.numberOfChannels);
  const sr = buf.sampleRate;
  const totalFrames = Math.round(total * sr);
  let failure: unknown = null;
  const enc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => (failure = e) });
  enc.configure({ codec, sampleRate: sr, numberOfChannels: ch, bitrate: 128_000 });
  const block = 4096;
  const startSrc = Math.round(offset * sr);
  for (let f = 0; f < totalFrames; f += block) {
    const n = Math.min(block, totalFrames - f);
    const data = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) {
      const src = buf.getChannelData(c);
      for (let k = 0; k < n; k++) {
        const s = startSrc + f + k;
        data[c * n + k] = s >= 0 && s < src.length ? src[s] : 0;
      }
    }
    const ad = new AudioData({ format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round((f / sr) * 1e6), data });
    enc.encode(ad);
    ad.close();
  }
  await enc.flush();
  enc.close();
  if (failure) throw failure;
}

/** 予備：実時間で録る（WebM） */
async function exportWithRecorder(p: Project, onProgress: (r: number) => void, size: { w: number; h: number }): Promise<VideoResult> {
  const flat = flatten(p);
  const total = totalDuration(p);
  const canvas = makeCanvas(size.w, size.h);
  const ctx = canvas.getContext("2d")!;
  drawAnimaticFrame(ctx, flat, 0, size.w, size.h);
  const stream = canvas.captureStream(p.fps);
  const mime = ["video/webm;codecs=vp9", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawAnimaticFrame(ctx, flat, Math.min(t, total), size.w, size.h);
      onProgress(Math.min(1, t / total));
      if (t >= total) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  });
  rec.stop();
  await done;
  const bytes = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer());
  return { bytes, ext: "webm", codec: mime };
}
