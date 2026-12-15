// 絵を描く処理。レイヤーの画像はキャンバスに展開して覚えておき、表示・書き出しで使い回す。
import { STAGE_H, STAGE_W, camAt, flatten, type Cam, type FlatPanel, type Layer, type Panel, type Project } from "./model";

type Entry = { src: string; canvas: HTMLCanvasElement; ready: boolean; pending?: Promise<void> };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;

export function onLayersLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const layersVersion = () => version;

function notify() {
  version++;
  listeners.forEach((f) => f());
}

export function makeCanvas(w = STAGE_W, h = STAGE_H): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** レイヤーの絵が入ったキャンバス（ステージと同じ大きさ）。読み込み中は空 */
export function layerCanvas(layer: Layer): HTMLCanvasElement {
  let e = cache.get(layer.id);
  if (e && e.src === layer.src) return e.canvas;
  const canvas = e?.canvas ?? makeCanvas();
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const entry: Entry = { src: layer.src, canvas, ready: !layer.src };
  cache.set(layer.id, entry);
  if (layer.src) {
    entry.pending = new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (cache.get(layer.id) === entry) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          entry.ready = true;
          notify();
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = layer.src;
    });
  }
  return canvas;
}

/** 描き終わったレイヤーを PNG にして返す（キャンバスはそのまま使い続ける） */
export function commitLayer(layer: Layer): string {
  const e = cache.get(layer.id);
  if (!e) return layer.src;
  const blank = isBlank(e.canvas);
  e.src = blank ? "" : e.canvas.toDataURL("image/png");
  e.ready = true;
  return e.src;
}

function isBlank(c: HTMLCanvasElement): boolean {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return false;
  return true;
}

/** 書き出しの前に、全レイヤーの絵が読み込み終わるのを待つ */
export async function ensureLoaded(p: Project): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const f of flatten(p))
    for (const l of f.panel.layers) {
      layerCanvas(l);
      const e = cache.get(l.id);
      if (e && !e.ready && e.pending) waits.push(e.pending);
    }
  await Promise.all(waits);
}

/** カメラを当てる変換。w×h の出力に、ステージを cam で切り取って描く */
export function applyCam(ctx: CanvasRenderingContext2D, cam: Cam, w: number, h: number) {
  ctx.scale(w / STAGE_W, h / STAGE_H);
  ctx.translate(STAGE_W / 2, STAGE_H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.rotate((-cam.rot * Math.PI) / 180);
  ctx.translate(-cam.x, -cam.y);
}

/** パネルの絵（紙＋レイヤー）をそのまま描く。座標はステージ座標 */
export function drawPanelLayers(ctx: CanvasRenderingContext2D, pn: Panel, opts: { paper?: boolean; skipLayerId?: string } = {}) {
  if (opts.paper !== false) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  }
  for (const l of pn.layers) {
    if (!l.visible || l.id === opts.skipLayerId) continue;
    ctx.globalAlpha = l.opacity;
    ctx.drawImage(layerCanvas(l), 0, 0);
  }
  ctx.globalAlpha = 1;
}

/** カメラ込みで1枚描く（再生・書き出し用） */
export function drawPanelFrame(ctx: CanvasRenderingContext2D, pn: Panel, local: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = "#2b2b2b";
  ctx.fillRect(0, 0, w, h);
  applyCam(ctx, camAt(pn, local), w, h);
  drawPanelLayers(ctx, pn);
  ctx.restore();
}

let fadeBuf: HTMLCanvasElement | null = null;

export function panelAtTime(flat: FlatPanel[], t: number): FlatPanel | undefined {
  if (!flat.length) return undefined;
  for (const f of flat) if (t < f.end) return f;
  return flat[flat.length - 1];
}

export function fadeLength(pn: Panel): number {
  return Math.min(0.5, pn.duration / 2);
}

/** 通しの時刻 t のアニマティクスの1コマを描く（切り替えのフェードも入れる） */
export function drawAnimaticFrame(ctx: CanvasRenderingContext2D, flat: FlatPanel[], t: number, w: number, h: number) {
  const f = panelAtTime(flat, t);
  if (!f) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const local = Math.min(t - f.start, f.panel.duration);
  const prev = flat[f.index - 1];
  const fl = fadeLength(f.panel);
  if (f.panel.transition === "fade" && prev && local < fl) {
    drawPanelFrame(ctx, prev.panel, prev.panel.duration, w, h);
    if (!fadeBuf || fadeBuf.width !== w || fadeBuf.height !== h) fadeBuf = makeCanvas(w, h);
    const b = fadeBuf.getContext("2d")!;
    drawPanelFrame(b, f.panel, local, w, h);
    ctx.globalAlpha = local / fl;
    ctx.drawImage(fadeBuf, 0, 0);
    ctx.globalAlpha = 1;
  } else {
    drawPanelFrame(ctx, f.panel, local, w, h);
  }
}

/** サムネイル（カメラなし、全体） */
export function drawThumb(canvas: HTMLCanvasElement, pn: Panel) {
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / STAGE_W, canvas.height / STAGE_H);
  drawPanelLayers(ctx, pn);
  ctx.restore();
}

/** カメラ枠の4隅（ステージ座標） */
export function camCorners(cam: Cam): [number, number][] {
  const hw = STAGE_W / 2 / cam.zoom;
  const hh = STAGE_H / 2 / cam.zoom;
  const r = (cam.rot * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => [cam.x + x * cos - y * sin, cam.y + x * sin + y * cos]);
}

/** カメラ枠を描く（ctx はステージ座標になっていること） */
export function strokeCamRect(ctx: CanvasRenderingContext2D, cam: Cam, color: string, dashed: boolean, lineWidth: number, label?: string) {
  const c = camCorners(cam);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(dashed ? [lineWidth * 4, lineWidth * 3] : []);
  ctx.beginPath();
  c.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  if (label) {
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = `bold ${lineWidth * 7}px sans-serif`;
    ctx.fillText(label, c[0][0] + lineWidth * 2, c[0][1] + lineWidth * 8);
  }
  ctx.restore();
}

/** 開始枠の中心から終了枠の中心へ矢印 */
export function drawCamArrow(ctx: CanvasRenderingContext2D, a: Cam, b: Cam, color: string, lineWidth: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  const head = lineWidth * 6;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x - Math.cos(ang) * head, b.y - Math.sin(ang) * head);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - Math.cos(ang - 0.4) * head * 1.4, b.y - Math.sin(ang - 0.4) * head * 1.4);
  ctx.lineTo(b.x - Math.cos(ang + 0.4) * head * 1.4, b.y - Math.sin(ang + 0.4) * head * 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
