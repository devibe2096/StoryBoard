// 真ん中の画面：パネルに描く／カメラ枠を動かす／再生中はアニマティクスを映す。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { STAGE_H, STAGE_W, mapPanel, type Cam, type FlatPanel, type Panel } from "./model";
import { camCorners, commitLayer, drawAnimaticFrame, drawCamArrow, drawPanelLayers, layerCanvas, makeCanvas, onLayersLoaded, strokeCamRect } from "./render";
import { store } from "./store";

export type Tool = "pen" | "eraser" | "camera";
export type CamKey = "start" | "end";

/** オニオンスキン（前後のパネルを薄く重ねる）の設定 */
export type OnionSettings = { enabled: boolean; before: number; after: number; opacity: number };
export const ONION_COLOR = { before: "#e0553a", after: "#2e9e6e" };
/** 重ねるパネル。offset は今のパネルからの距離（前は負、後は正） */
export type OnionPanel = { panel: Panel; offset: number };

type Props = {
  panel: Panel;
  onionPanels: OnionPanel[];
  tool: Tool;
  color: string;
  size: number;
  onion: OnionSettings;
  camKey: CamKey;
  setCamKey: (k: CamKey) => void;
  /** 再生・プレビュー中は時刻が入る（描けない） */
  previewTime: number | null;
  flat: FlatPanel[];
  onDropImage: (f: File) => void;
};

const CAM_COLOR = { start: "#33b3b1", end: "#f0704f" };
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

export function Editor(props: Props) {
  const { panel, tool, previewTime } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 800, h: 450 });
  const [, setLoaded] = useState(0);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<null | DragState>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const onionBuf = useRef<HTMLCanvasElement | null>(null);
  const raf = useRef(0);

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => onLayersLoaded(() => setLoaded((v) => v + 1)), []);

  const view = () => {
    const m = previewTime !== null ? 0.02 : tool === "camera" ? 0.16 : 0.04;
    const s = Math.min((box.w * (1 - 2 * m)) / STAGE_W, (box.h * (1 - 2 * m)) / STAGE_H);
    return { s, ox: (box.w - STAGE_W * s) / 2, oy: (box.h - STAGE_H * s) / 2 };
  };

  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const p = propsRef.current;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) {
      c.width = Math.round(box.w * dpr);
      c.height = Math.round(box.h * dpr);
    }
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#24262b";
    ctx.fillRect(0, 0, box.w, box.h);
    const { s, ox, oy } = view();

    if (p.previewTime !== null) {
      ctx.save();
      ctx.translate(ox, oy);
      drawAnimaticFrame(ctx, p.flat, p.previewTime, STAGE_W * s, STAGE_H * s);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(s, s);
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = 18 / s;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.shadowBlur = 0;
    if (p.onion.enabled && p.onionPanels.length) {
      onionBuf.current ??= makeCanvas();
      const o = onionBuf.current.getContext("2d")!;
      // 遠いものから描き、近いものほど濃くする
      const list = [...p.onionPanels].sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset));
      for (const { panel: op, offset } of list) {
        o.clearRect(0, 0, STAGE_W, STAGE_H);
        drawPanelLayers(o, op, { paper: false });
        o.globalCompositeOperation = "source-in";
        o.fillStyle = offset < 0 ? ONION_COLOR.before : ONION_COLOR.after;
        o.fillRect(0, 0, STAGE_W, STAGE_H);
        o.globalCompositeOperation = "source-over";
        ctx.globalAlpha = onionAlpha(p.onion.opacity, Math.abs(offset));
        ctx.drawImage(onionBuf.current, 0, 0);
      }
      ctx.globalAlpha = 1;
    }
    drawPanelLayers(ctx, p.panel, { paper: false });
    ctx.restore();

    // カメラ枠
    if (p.tool === "camera" || p.panel.camera.enabled) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(s, s);
      const lw = 2 / s;
      const cam = p.panel.camera;
      const active = p.tool === "camera";
      const alpha = active ? 1 : 0.55;
      ctx.globalAlpha = alpha;
      strokeCamRect(ctx, cam.start, CAM_COLOR.start, false, active && p.camKey === "start" ? lw * 1.8 : lw, "開始");
      strokeCamRect(ctx, cam.end, CAM_COLOR.end, true, active && p.camKey === "end" ? lw * 1.8 : lw, "終了");
      drawCamArrow(ctx, cam.start, cam.end, CAM_COLOR.end, lw);
      if (active) {
        for (const [x, y] of camCorners(cam[p.camKey])) {
          ctx.fillStyle = CAM_COLOR[p.camKey];
          ctx.fillRect(x - 5 / s, y - 5 / s, 10 / s, 10 / s);
        }
      }
      ctx.restore();
    }

    // ペン先
    const h = hover.current;
    if (h && p.tool !== "camera") {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(s, s);
      ctx.strokeStyle = p.tool === "eraser" ? "#888" : p.color;
      ctx.lineWidth = 1 / s;
      ctx.beginPath();
      ctx.arc(h.x, h.y, Math.max(1, p.size / 2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  const requestDraw = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(draw);
  };

  useEffect(() => {
    draw();
  });

  const toStage = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const { s, ox, oy } = view();
    return { x: (e.clientX - r.left - ox) / s, y: (e.clientY - r.top - oy) / s };
  };

  const activeLayer = () => panel.layers.find((l) => l.id === panel.activeLayerId) ?? panel.layers[panel.layers.length - 1];

  const onPointerDown = (e: React.PointerEvent) => {
    if (previewTime !== null || e.button !== 0) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const pt = toStage(e);
    if (tool === "camera") {
      drag.current = startCamDrag(pt);
      return;
    }
    const layer = activeLayer();
    if (!layer || !layer.visible) return;
    const lc = layerCanvas(layer);
    const ctx = lc.getContext("2d")!;
    drag.current = { kind: "stroke", ctx, layerId: layer.id, pts: [{ ...pt, p: pressure(e) }] };
    // 点だけでも描く
    paintDot(ctx, pt.x, pt.y, width(pressure(e)));
    requestDraw();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pt = toStage(e);
    hover.current = pt;
    const d = drag.current;
    if (!d) {
      if (tool !== "camera") requestDraw();
      return;
    }
    if (d.kind === "stroke") {
      const evs = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
      const list = evs.length ? evs : [e.nativeEvent];
      for (const ev of list) {
        const q = toStage(ev);
        d.pts.push({ ...q, p: ev.pointerType === "pen" ? ev.pressure : 0.5 });
        strokeLast(d);
      }
      requestDraw();
    } else {
      moveCamDrag(d, pt);
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "stroke") {
      const layer = panel.layers.find((l) => l.id === d.layerId);
      if (!layer) return;
      const src = commitLayer(layer);
      store.update((p) => mapPanel(p, panel.id, (pn) => ({ ...pn, layers: pn.layers.map((l) => (l.id === layer.id ? { ...l, src } : l)) })));
    } else {
      store.endMerge();
    }
  };

  // ---- 線 ----
  const pressure = (e: React.PointerEvent | PointerEvent) => (e.pointerType === "pen" ? e.pressure || 0.5 : 0.5);
  const width = (pr: number) => Math.max(0.5, props.size * (0.3 + pr * 1.4));

  function setupCtx(ctx: CanvasRenderingContext2D) {
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    ctx.strokeStyle = props.color;
    ctx.fillStyle = props.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  function paintDot(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
    setupCtx(ctx);
    ctx.beginPath();
    ctx.arc(x, y, w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }

  function strokeLast(d: StrokeDrag) {
    const n = d.pts.length;
    if (n < 2) return;
    const ctx = d.ctx;
    setupCtx(ctx);
    const a = d.pts[n - 3] ?? d.pts[n - 2];
    const b = d.pts[n - 2];
    const c = d.pts[n - 1];
    const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const m2 = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    ctx.lineWidth = width((b.p + c.p) / 2);
    ctx.beginPath();
    ctx.moveTo(n === 2 ? b.x : m1.x, n === 2 ? b.y : m1.y);
    ctx.quadraticCurveTo(b.x, b.y, m2.x, m2.y);
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  }

  // ---- カメラ枠 ----
  function local(cam: Cam, pt: { x: number; y: number }) {
    const r = (-cam.rot * Math.PI) / 180;
    const dx = pt.x - cam.x;
    const dy = pt.y - cam.y;
    return { lx: dx * Math.cos(r) - dy * Math.sin(r), ly: dx * Math.sin(r) + dy * Math.cos(r) };
  }

  function hit(cam: Cam, pt: { x: number; y: number }): "corner" | "inside" | null {
    const { s } = view();
    const tol = 14 / s;
    const { lx, ly } = local(cam, pt);
    const hw = STAGE_W / 2 / cam.zoom;
    const hh = STAGE_H / 2 / cam.zoom;
    if (Math.abs(Math.abs(lx) - hw) < tol && Math.abs(Math.abs(ly) - hh) < tol) return "corner";
    if (Math.abs(lx) < hw && Math.abs(ly) < hh) return "inside";
    return null;
  }

  function startCamDrag(pt: { x: number; y: number }): CamDrag | null {
    const cam = panel.camera;
    const order: CamKey[] = props.camKey === "start" ? ["start", "end"] : ["end", "start"];
    for (const k of order) {
      const h = hit(cam[k], pt);
      if (h === "corner") return begin(k, "scale", pt);
    }
    for (const k of order) {
      const h = hit(cam[k], pt);
      if (h === "inside") return begin(k, "move", pt);
    }
    return begin(props.camKey, "move", pt);
  }

  function begin(key: CamKey, mode: "move" | "scale", pt: { x: number; y: number }): CamDrag {
    if (key !== props.camKey) props.setCamKey(key);
    return { kind: "cam", key, mode, from: pt, cam0: { ...panel.camera[key] }, mergeKey: `cam:${panel.id}:${key}:${Date.now()}` };
  }

  function moveCamDrag(d: CamDrag, pt: { x: number; y: number }) {
    let next: Cam;
    if (d.mode === "move") {
      next = { ...d.cam0, x: d.cam0.x + pt.x - d.from.x, y: d.cam0.y + pt.y - d.from.y };
    } else {
      const { lx, ly } = local(d.cam0, pt);
      const half = Math.max(Math.abs(lx), (Math.abs(ly) * STAGE_W) / STAGE_H, 4);
      next = { ...d.cam0, zoom: clampZoom(STAGE_W / 2 / half) };
    }
    setCam(d.key, next, d.mergeKey);
  }

  function setCam(key: CamKey, cam: Cam, merge?: string) {
    store.update((p) => mapPanel(p, panel.id, (pn) => ({ ...pn, camera: { ...pn.camera, enabled: true, [key]: cam } })), merge);
  }

  const onWheel = (e: React.WheelEvent) => {
    if (tool !== "camera" || previewTime !== null) return;
    const cam = panel.camera[props.camKey];
    const f = Math.exp(-e.deltaY * 0.0015);
    setCam(props.camKey, { ...cam, zoom: clampZoom(cam.zoom * f) }, `wheel:${panel.id}:${props.camKey}`);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
    if (f) props.onDropImage(f);
  };

  const cursor = previewTime !== null ? "default" : tool === "camera" ? "move" : "none";

  return (
    <div className="editor" ref={wrapRef} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <canvas
        ref={canvasRef}
        data-testid="stage"
        style={{ width: box.w, height: box.h, cursor, touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          hover.current = null;
          requestDraw();
        }}
        onWheel={onWheel}
      />
      {previewTime === null && !activeLayer()?.visible && tool !== "camera" && <div className="editor-note">選んでいるレイヤーが非表示なので描けません</div>}
    </div>
  );
}

/** 距離 1 で設定の濃さ、離れるほど薄く */
export function onionAlpha(opacity: number, distance: number): number {
  return opacity * Math.pow(0.55, distance - 1);
}

const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

type StrokeDrag = { kind: "stroke"; ctx: CanvasRenderingContext2D; layerId: string; pts: { x: number; y: number; p: number }[] };
type CamDrag = { kind: "cam"; key: CamKey; mode: "move" | "scale"; from: { x: number; y: number }; cam0: Cam; mergeKey: string };
type DragState = StrokeDrag | CamDrag | null;


