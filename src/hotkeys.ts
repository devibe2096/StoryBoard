// ホットキー（ショートカット）の定義・保存・照合。
// 画面の操作は「操作ID」で呼び、キーの割り当ては localStorage に差分だけ保存する。
import { useSyncExternalStore } from "react";

export type ActionId =
  | "play" | "toolPen" | "toolEraser" | "toolCamera" | "onion" | "preview" | "loop"
  | "sizeDown" | "sizeUp" | "camStart" | "camEnd"
  | "prevPanel" | "nextPanel" | "prevCut" | "nextCut" | "prevScene" | "nextScene" | "firstPanel" | "lastPanel"
  | "addPanel" | "addCut" | "addScene" | "dupPanel"
  | "movePanelBack" | "movePanelFwd"
  | "delPanel" | "delCut" | "delScene"
  | "undo" | "redo" | "new" | "open" | "save" | "saveAs"
  | "importImage" | "importAudio" | "exportPDF" | "exportPNG" | "exportVideo"
  | "openSettings";

export interface ActionDef {
  id: ActionId;
  group: string;
  label: string;
  def: string;
  /** 文字入力中でも効かせる（保存・開く・設定など） */
  global?: boolean;
}

export const ACTIONS: ActionDef[] = [
  { id: "play", group: "再生", label: "再生 / 停止", def: "Space" },
  { id: "loop", group: "再生", label: "くり返しの入/切", def: "" },
  { id: "preview", group: "再生", label: "カメラ込みで見る", def: "P" },
  { id: "prevPanel", group: "移動", label: "前のパネルへ", def: "ArrowLeft" },
  { id: "nextPanel", group: "移動", label: "次のパネルへ", def: "ArrowRight" },
  { id: "prevCut", group: "移動", label: "前のカットへ", def: "ArrowUp" },
  { id: "nextCut", group: "移動", label: "次のカットへ", def: "ArrowDown" },
  { id: "prevScene", group: "移動", label: "前のシーンへ", def: "PageUp" },
  { id: "nextScene", group: "移動", label: "次のシーンへ", def: "PageDown" },
  { id: "firstPanel", group: "移動", label: "最初のパネルへ", def: "Home" },
  { id: "lastPanel", group: "移動", label: "最後のパネルへ", def: "End" },
  { id: "toolPen", group: "描画", label: "ペン", def: "B" },
  { id: "toolEraser", group: "描画", label: "消しゴム", def: "E" },
  { id: "toolCamera", group: "描画", label: "カメラ", def: "C" },
  { id: "onion", group: "描画", label: "オニオンスキンの入/切", def: "O" },
  { id: "sizeDown", group: "描画", label: "ペンを細く", def: "[" },
  { id: "sizeUp", group: "描画", label: "ペンを太く", def: "]" },
  { id: "camStart", group: "描画", label: "カメラ：開始枠を操作", def: "" },
  { id: "camEnd", group: "描画", label: "カメラ：終了枠を操作", def: "" },
  { id: "addPanel", group: "コマ割り", label: "パネルを追加", def: "N" },
  { id: "addCut", group: "コマ割り", label: "カットを追加", def: "Ctrl+N" },
  { id: "addScene", group: "コマ割り", label: "シーンを追加", def: "Ctrl+Shift+N" },
  { id: "dupPanel", group: "コマ割り", label: "パネルを複製", def: "Ctrl+D" },
  { id: "movePanelBack", group: "コマ割り", label: "パネルを前へ動かす", def: "Alt+ArrowLeft" },
  { id: "movePanelFwd", group: "コマ割り", label: "パネルを後へ動かす", def: "Alt+ArrowRight" },
  { id: "delPanel", group: "コマ割り", label: "パネルを削除", def: "" },
  { id: "delCut", group: "コマ割り", label: "カットを削除", def: "" },
  { id: "delScene", group: "コマ割り", label: "シーンを削除", def: "" },
  { id: "undo", group: "編集", label: "元に戻す", def: "Ctrl+Z" },
  { id: "redo", group: "編集", label: "やり直す", def: "Ctrl+Y" },
  { id: "new", group: "ファイル", label: "新規", def: "", global: true },
  { id: "open", group: "ファイル", label: "開く", def: "Ctrl+O", global: true },
  { id: "save", group: "ファイル", label: "保存", def: "Ctrl+S", global: true },
  { id: "saveAs", group: "ファイル", label: "別名で保存", def: "Ctrl+Shift+S", global: true },
  { id: "importImage", group: "ファイル", label: "画像を取り込む", def: "" },
  { id: "importAudio", group: "ファイル", label: "音声を読み込む", def: "" },
  { id: "exportPDF", group: "書き出し", label: "PDF を書き出す", def: "" },
  { id: "exportPNG", group: "書き出し", label: "画像を書き出す", def: "" },
  { id: "exportVideo", group: "書き出し", label: "動画を書き出す", def: "" },
  { id: "openSettings", group: "設定", label: "ホットキー設定を開く", def: "Ctrl+,", global: true },
];

const KEY = "storyboard.hotkeys";
type Overrides = Partial<Record<ActionId, string>>;

function load(): Overrides {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

let overrides: Overrides = load();
const listeners = new Set<() => void>();
let snapshot = 0;
const emit = () => {
  snapshot++;
  listeners.forEach((l) => l());
};
const persist = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(overrides));
  } catch {
    /* 保存できなくても動く */
  }
};

/** 今の割り当て（"" は割り当てなし） */
export function getBinding(id: ActionId): string {
  if (id in overrides) return overrides[id] ?? "";
  return ACTIONS.find((a) => a.id === id)!.def;
}
export function getBindings(): Record<ActionId, string> {
  const r = {} as Record<ActionId, string>;
  for (const a of ACTIONS) r[a.id] = getBinding(a.id);
  return r;
}
export function setBinding(id: ActionId, combo: string) {
  const def = ACTIONS.find((a) => a.id === id)!.def;
  if (combo === def) delete overrides[id];
  else overrides[id] = combo;
  persist();
  emit();
}
export function resetBinding(id: ActionId) {
  delete overrides[id];
  persist();
  emit();
}
export function resetAllBindings() {
  overrides = {};
  persist();
  emit();
}
export function useBindings() {
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => snapshot,
  );
  return getBindings();
}

/** キーの重なり：同じキーが割り当てられている操作の一覧（2つ以上のものだけ） */
export function findConflicts(b: Record<ActionId, string> = getBindings()): Map<string, ActionId[]> {
  const m = new Map<string, ActionId[]>();
  for (const a of ACTIONS) {
    const c = b[a.id];
    if (!c) continue;
    m.set(c, [...(m.get(c) ?? []), a.id]);
  }
  for (const [k, v] of [...m]) if (v.length < 2) m.delete(k);
  return m;
}

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"]);

/** キー入力を "Ctrl+Shift+S" の形に直す。修飾キーだけのときは null */
export function eventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === "Dead" || e.key === "Process") return null;
  let k = e.key;
  if (k === " ") k = "Space";
  else if (k.length === 1) k = k.toUpperCase();
  const mods = [];
  if (e.ctrlKey || e.metaKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  // Shift 付きの記号は記号自体が変わるので、文字キー以外では Shift を表に出さない
  if (e.shiftKey && !(k.length === 1 && !/[A-Z0-9]/.test(k))) mods.push("Shift");
  return [...mods, k].join("+");
}

const KEY_LABEL: Record<string, string> = {
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
  Space: "Space", PageUp: "PageUp", PageDown: "PageDown",
};
/** 画面に出す表記 */
export function comboLabel(c: string): string {
  if (!c) return "なし";
  return c.split("+").map((p) => KEY_LABEL[p] ?? p).join("+");
}
/** ボタンの文字の後ろに付ける "(B)" */
export function hint(c: string): string {
  return c ? ` (${comboLabel(c)})` : "";
}

/** このキー入力に当たる操作を探す（重なっていたら先に定義された方） */
export function findAction(e: KeyboardEvent, b: Record<ActionId, string>, typing: boolean): ActionId | null {
  const c = eventToCombo(e);
  if (!c) return null;
  for (const a of ACTIONS) {
    if (b[a.id] !== c) continue;
    if (typing && !a.global) continue;
    return a.id;
  }
  // 昔からの Ctrl+Shift+Z（やり直し）は、他に使われていなければ今まで通り効かせる
  if (c === "Ctrl+Shift+Z" && !typing) return "redo";
  return null;
}
