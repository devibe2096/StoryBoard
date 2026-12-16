// 絵コンテのデータの形。プロジェクト → シーン → カット → パネル → レイヤー。
// 絵はレイヤーごとに PNG の dataURL で持つ（保存ファイルは JSON 1つで完結）。

export const STAGE_W = 1280;
export const STAGE_H = 720;

export type Cam = {
  /** 画面の中心（ステージ座標、px） */
  x: number;
  y: number;
  /** 1 = ステージ全体。2 = 半分の範囲を拡大 */
  zoom: number;
  /** 回転（度） */
  rot: number;
};

export type Easing = "linear" | "ease" | "easeIn" | "easeOut";

export type Layer = {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  /** PNG dataURL。空文字は何も描かれていない */
  src: string;
};

export type Transition = "cut" | "fade";

export type Panel = {
  id: string;
  /** 尺（秒） */
  duration: number;
  dialogue: string;
  action: string;
  notes: string;
  layers: Layer[];
  activeLayerId: string;
  camera: { enabled: boolean; start: Cam; end: Cam; easing: Easing };
  /** このパネルに入るときの切り替え */
  transition: Transition;
};

export type Cut = { id: string; name: string; panels: Panel[] };
export type Scene = { id: string; name: string; cuts: Cut[] };

export type Project = {
  format: "storyboard-project";
  version: 1;
  title: string;
  fps: number;
  scenes: Scene[];
  audio?: { name: string; src: string; offset: number } | null;
};

let counter = 0;
export function uid(prefix = "id"): string {
  counter++;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const fullCam = (): Cam => ({ x: STAGE_W / 2, y: STAGE_H / 2, zoom: 1, rot: 0 });

export function newLayer(name: string): Layer {
  return { id: uid("ly"), name, visible: true, opacity: 1, src: "" };
}

export function newPanel(duration = 2): Panel {
  const bg = newLayer("下描き");
  const line = newLayer("線画");
  return {
    id: uid("pn"),
    duration,
    dialogue: "",
    action: "",
    notes: "",
    layers: [bg, line],
    activeLayerId: line.id,
    camera: { enabled: false, start: fullCam(), end: fullCam(), easing: "ease" },
    transition: "cut",
  };
}

export function newCut(name: string): Cut {
  return { id: uid("ct"), name, panels: [newPanel()] };
}

export function newScene(name: string): Scene {
  return { id: uid("sc"), name, cuts: [newCut("1")] };
}

export function newProject(): Project {
  return { format: "storyboard-project", version: 1, title: "無題の絵コンテ", fps: 24, scenes: [newScene("シーン1")], audio: null };
}

/** パネルを再生順に並べた一覧（どのシーン・カットに属するか付き） */
export type FlatPanel = {
  panel: Panel;
  scene: Scene;
  cut: Cut;
  sceneIndex: number;
  cutIndex: number;
  panelIndex: number;
  /** 通しのカット番号（1始まり） */
  cutNumber: number;
  /** 通し番号（0始まり） */
  index: number;
  start: number;
  end: number;
};

export function flatten(p: Project): FlatPanel[] {
  const out: FlatPanel[] = [];
  let t = 0;
  let cutNumber = 0;
  p.scenes.forEach((scene, sceneIndex) =>
    scene.cuts.forEach((cut, cutIndex) => {
      cutNumber++;
      cut.panels.forEach((panel, panelIndex) => {
        out.push({ panel, scene, cut, sceneIndex, cutIndex, panelIndex, cutNumber, index: out.length, start: t, end: t + panel.duration });
        t += panel.duration;
      });
    }),
  );
  return out;
}

export function totalDuration(p: Project): number {
  let t = 0;
  for (const s of p.scenes) for (const c of s.cuts) for (const pn of c.panels) t += pn.duration;
  return t;
}

export function cutDuration(c: Cut): number {
  return c.panels.reduce((a, p) => a + p.duration, 0);
}

// ---------- 形を変える小さな関数（元のオブジェクトは変えずに新しいものを返す） ----------

export function mapPanel(p: Project, panelId: string, fn: (pn: Panel) => Panel): Project {
  return {
    ...p,
    scenes: p.scenes.map((s) => ({
      ...s,
      cuts: s.cuts.map((c) => (c.panels.some((x) => x.id === panelId) ? { ...c, panels: c.panels.map((x) => (x.id === panelId ? fn(x) : x)) } : c)),
    })),
  };
}

export function mapCut(p: Project, cutId: string, fn: (c: Cut) => Cut): Project {
  return { ...p, scenes: p.scenes.map((s) => (s.cuts.some((c) => c.id === cutId) ? { ...s, cuts: s.cuts.map((c) => (c.id === cutId ? fn(c) : c)) } : s)) };
}

export function mapScene(p: Project, sceneId: string, fn: (s: Scene) => Scene): Project {
  return { ...p, scenes: p.scenes.map((s) => (s.id === sceneId ? fn(s) : s)) };
}

function move<T>(arr: T[], from: number, to: number): T[] {
  const a = arr.slice();
  const [x] = a.splice(from, 1);
  a.splice(Math.max(0, Math.min(a.length, to)), 0, x);
  return a;
}

/** パネルを再生順で dir だけ動かす。カットの端を越えたら隣のカットへ移る */
export function movePanel(p: Project, panelId: string, dir: -1 | 1): Project {
  const flat = flatten(p);
  const f = flat.find((x) => x.panel.id === panelId);
  if (!f) return p;
  const n = f.cut.panels.length;
  const ni = f.panelIndex + dir;
  if (ni >= 0 && ni < n) return mapCut(p, f.cut.id, (c) => ({ ...c, panels: move(c.panels, f.panelIndex, ni) }));
  // 隣のカットへ
  const cuts = p.scenes.flatMap((s) => s.cuts);
  const ci = cuts.findIndex((c) => c.id === f.cut.id);
  const target = cuts[ci + dir];
  if (!target || n <= 1) return p;
  let q = mapCut(p, f.cut.id, (c) => ({ ...c, panels: c.panels.filter((x) => x.id !== panelId) }));
  q = mapCut(q, target.id, (c) => ({ ...c, panels: dir < 0 ? [...c.panels, f.panel] : [f.panel, ...c.panels] }));
  return q;
}

/** 再生順の位置 toIndex にパネルを移す（タイムラインのドラッグ用）。移り先のカットに入る */
export function movePanelTo(p: Project, panelId: string, toIndex: number): Project {
  const flat = flatten(p);
  const from = flat.find((x) => x.panel.id === panelId);
  if (!from) return p;
  if (from.index === toIndex || from.index + 1 === toIndex) return p;
  if (from.cut.panels.length <= 1) return p; // カットを空にはしない
  const anchor = flat[Math.min(toIndex, flat.length - 1)];
  const after = toIndex >= flat.length;
  let q = mapCut(p, from.cut.id, (c) => ({ ...c, panels: c.panels.filter((x) => x.id !== panelId) }));
  q = mapCut(q, anchor.cut.id, (c) => {
    const panels = c.panels.slice();
    let at = panels.findIndex((x) => x.id === anchor.panel.id);
    if (after) at++;
    panels.splice(at, 0, from.panel);
    return { ...c, panels };
  });
  return q;
}

export function moveCut(p: Project, cutId: string, dir: -1 | 1): Project {
  const s = p.scenes.find((s) => s.cuts.some((c) => c.id === cutId));
  if (!s) return p;
  const i = s.cuts.findIndex((c) => c.id === cutId);
  const j = i + dir;
  if (j < 0 || j >= s.cuts.length) {
    // 隣のシーンへ
    const si = p.scenes.indexOf(s);
    const t = p.scenes[si + dir];
    if (!t || s.cuts.length <= 1) return p;
    const cut = s.cuts[i];
    let q = mapScene(p, s.id, (x) => ({ ...x, cuts: x.cuts.filter((c) => c.id !== cutId) }));
    q = mapScene(q, t.id, (x) => ({ ...x, cuts: dir < 0 ? [...x.cuts, cut] : [cut, ...x.cuts] }));
    return q;
  }
  return mapScene(p, s.id, (x) => ({ ...x, cuts: move(x.cuts, i, j) }));
}

export function moveScene(p: Project, sceneId: string, dir: -1 | 1): Project {
  const i = p.scenes.findIndex((s) => s.id === sceneId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= p.scenes.length) return p;
  return { ...p, scenes: move(p.scenes, i, j) };
}

/** 選んでいるレイヤーのすぐ上に layer を入れて、それを選ぶ */
export function insertLayerAfterActive(pn: Panel, layer: Layer): Panel {
  const i = pn.layers.findIndex((l) => l.id === pn.activeLayerId);
  const layers = pn.layers.slice();
  layers.splice(i + 1, 0, layer);
  return { ...pn, layers, activeLayerId: layer.id };
}

/** 中身ごと複製（IDは振り直し） */
export function clonePanel(pn: Panel): Panel {
  const idMap = new Map<string, string>();
  const layers = pn.layers.map((l) => {
    const id = uid("ly");
    idMap.set(l.id, id);
    return { ...l, id };
  });
  return { ...pn, id: uid("pn"), layers, activeLayerId: idMap.get(pn.activeLayerId) ?? layers[0].id, camera: structuredClone(pn.camera) };
}

/** 読み込んだ JSON を確かめて、足りない項目を補う */
export function normalizeProject(raw: unknown): Project {
  const r = raw as Partial<Project>;
  if (!r || r.format !== "storyboard-project" || !Array.isArray(r.scenes)) throw new Error("絵コンテのプロジェクトファイルではありません");
  const base = newProject();
  // パネルの無いカット・カットの無いシーンは捨てる（画面側は「パネルが1つはある」前提）
  const scenes = r.scenes
    .map((s) => ({
      ...s,
      cuts: s.cuts
        .map((c) => ({
          ...c,
          panels: c.panels.map((pn) => {
            const d = newPanel();
            const layers = pn.layers?.length ? pn.layers : d.layers;
            return {
              ...d,
              ...pn,
              camera: { ...d.camera, ...(pn.camera ?? {}) },
              layers,
              // 選んでいるレイヤーが実在しなければ先頭にする
              activeLayerId: layers.some((l) => l.id === pn.activeLayerId) ? pn.activeLayerId : layers[layers.length - 1].id,
            };
          }),
        }))
        .filter((c) => c.panels.length),
    }))
    .filter((s) => s.cuts.length);
  return {
    ...base,
    ...r,
    fps: Number.isFinite(r.fps) && r.fps! > 0 ? r.fps! : base.fps,
    audio: r.audio ?? null,
    scenes: scenes.length ? scenes : base.scenes,
  } as Project;
}

// ---------- カメラ ----------

export function easeT(t: number, e: Easing): number {
  t = Math.max(0, Math.min(1, t));
  switch (e) {
    case "linear":
      return t;
    case "easeIn":
      return t * t;
    case "easeOut":
      return 1 - (1 - t) * (1 - t);
    default:
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
}

export function lerpCam(a: Cam, b: Cam, t: number): Cam {
  // ズームは掛け算で補間すると見た目の速さが一定になる
  // 倍率が 0 以下だと log が NaN になるので下限を置く
  const za = Math.max(a.zoom, 0.01);
  const zb = Math.max(b.zoom, 0.01);
  const zoom = Math.exp(Math.log(za) + (Math.log(zb) - Math.log(za)) * t);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, zoom, rot: a.rot + (b.rot - a.rot) * t };
}

export function camAt(pn: Panel, local: number): Cam {
  if (!pn.camera.enabled) return fullCam();
  const t = pn.duration > 0 ? local / pn.duration : 0;
  return lerpCam(pn.camera.start, pn.camera.end, easeT(t, pn.camera.easing));
}

/** カメラの動きを言葉にする（絵コンテシートの「内容」欄用） */
export function describeCamera(pn: Panel): string {
  if (!pn.camera.enabled) return "";
  const { start: a, end: b } = pn.camera;
  const parts: string[] = [];
  const dz = b.zoom / a.zoom;
  if (dz > 1.03) parts.push(`T.U.（寄り）×${a.zoom.toFixed(2)}→×${b.zoom.toFixed(2)}`);
  else if (dz < 0.97) parts.push(`T.B.（引き）×${a.zoom.toFixed(2)}→×${b.zoom.toFixed(2)}`);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) > 8) {
    const h = Math.abs(dx) > 8 ? (dx > 0 ? "右" : "左") : "";
    const v = Math.abs(dy) > 8 ? (dy > 0 ? "下" : "上") : "";
    parts.push(`PAN ${v}${h}へ`);
  }
  if (Math.abs(b.rot - a.rot) > 0.5) parts.push(`回転 ${a.rot.toFixed(0)}°→${b.rot.toFixed(0)}°`);
  if (!parts.length) {
    if (Math.abs(a.zoom - 1) > 0.01 || Math.hypot(a.x - STAGE_W / 2, a.y - STAGE_H / 2) > 4) return `カメラ固定（×${a.zoom.toFixed(2)}）`;
    return "";
  }
  return "カメラ: " + parts.join("、");
}

export function formatTime(sec: number, fps: number): string {
  // 先にコマ数へ丸めてから分ける（1.99 秒が「1+24」にならないように）
  const total = Math.round(sec * fps);
  const s = Math.floor(total / fps);
  const f = total - s * fps;
  return `${s}+${String(f).padStart(2, "0")}`;
}
