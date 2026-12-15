// プロジェクトの状態と「元に戻す／やり直す」。
import { useSyncExternalStore } from "react";
import { newProject, type Project } from "./model";

const LIMIT = 150;

class Store {
  project: Project = newProject();
  private undoStack: Project[] = [];
  private redoStack: Project[] = [];
  private mergeKey: string | null = null;
  private listeners = new Set<() => void>();
  /** 保存してから変わったか */
  dirty = false;
  path: string | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private emit() {
    this.listeners.forEach((f) => f());
  }

  /**
   * 形を変える。merge に同じキーを続けて渡すと、まとめて1回の「元に戻す」になる
   * （ドラッグ中や文字入力中）。
   */
  update(fn: (p: Project) => Project, merge?: string) {
    const next = fn(this.project);
    if (next === this.project) return;
    if (!merge || merge !== this.mergeKey) {
      this.undoStack.push(this.project);
      if (this.undoStack.length > LIMIT) this.undoStack.shift();
    }
    this.mergeKey = merge ?? null;
    this.redoStack = [];
    this.project = next;
    this.dirty = true;
    this.emit();
  }

  endMerge() {
    this.mergeKey = null;
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.project);
    this.project = prev;
    this.mergeKey = null;
    this.dirty = true;
    this.emit();
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.project);
    this.project = next;
    this.mergeKey = null;
    this.dirty = true;
    this.emit();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** 開いたファイル・新規作成で丸ごと入れ替える（履歴は消す） */
  replace(p: Project, path: string | null) {
    this.project = p;
    this.undoStack = [];
    this.redoStack = [];
    this.mergeKey = null;
    this.path = path;
    this.dirty = false;
    this.emit();
  }

  markSaved(path: string) {
    this.path = path;
    this.dirty = false;
    this.emit();
  }
}

export const store = new Store();

export function useProject(): Project {
  return useSyncExternalStore(store.subscribe, () => store.project);
}

/** dirty・path など、プロジェクト以外の変化も拾う */
let tick = 0;
store.subscribe(() => tick++);
export function useStoreTick(): number {
  return useSyncExternalStore(store.subscribe, () => tick);
}
