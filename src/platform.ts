// ファイルの保存・読み込み。デスクトップ（Tauri）ではダイアログ＋Rust で書き、
// ブラウザ（テスト用）ではダウンロード／ファイル選択で代わりにする。
import { invoke } from "@tauri-apps/api/core";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Filter = { name: string; extensions: string[] };

export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
}

function download(name: string, bytes: Uint8Array, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** 保存先を聞いて書く。キャンセルなら null */
export async function saveAs(defaultName: string, bytes: Uint8Array, filter: Filter, mime: string): Promise<string | null> {
  if (!isTauri) {
    download(defaultName, bytes, mime);
    return defaultName;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: defaultName, filters: [filter] });
  if (!path) return null;
  await writeBytes(path, bytes);
  return path;
}

/** フォルダーを聞いて、複数ファイルを書く */
export async function saveManyToFolder(files: { name: string; bytes: Uint8Array; mime: string }[]): Promise<string | null> {
  if (!isTauri) {
    for (const f of files) download(f.name, f.bytes, f.mime);
    return "ダウンロード";
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, title: "書き出し先のフォルダー" });
  if (!dir || Array.isArray(dir)) return null;
  for (const f of files) await writeBytes(`${dir}\\${f.name}`, f.bytes);
  return dir;
}

/** プロジェクトファイル（.sbd）を選んで中身を返す */
export async function openText(filter: Filter): Promise<{ path: string; text: string } | null> {
  if (!isTauri) {
    const file = await pickFile("." + filter.extensions.join(",."));
    if (!file) return null;
    return { path: file.name, text: await file.text() };
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({ filters: [filter] });
  if (!path || Array.isArray(path)) return null;
  return { path, text: await invoke<string>("read_text", { path }) };
}

/** 画像・音声など、ファイルを選ばせて File で返す（どちらの環境でも input を使う） */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function autosave(json: string): Promise<void> {
  if (isTauri) await invoke("autosave", { json });
}

export async function loadAutosave(): Promise<string | null> {
  if (!isTauri) return null;
  return invoke<string | null>("load_autosave");
}

export function fileToDataURL(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export async function confirmAsk(message: string): Promise<boolean> {
  if (!isTauri) return window.confirm(message);
  const { ask } = await import("@tauri-apps/plugin-dialog");
  return ask(message, { title: "コマ帳", kind: "warning" });
}

export async function setWindowTitle(title: string): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTitle(title).catch(() => {});
}
