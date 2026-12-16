import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Editor, ONION_COLOR, type CamKey, type OnionPanel, type OnionSettings, type Tool } from "./Editor";
import { exportAnimatic, exportSheetPDF, exportSheetPNGs, safeName } from "./exporters";
import { HotkeySettings } from "./HotkeySettings";
import { findAction, hint, useBindings, type ActionId } from "./hotkeys";
import { Inspector } from "./Inspector";
import { STAGE_H, STAGE_W, clonePanel, flatten, insertLayerAfterActive, movePanel, mapCut, mapScene, newCut, newLayer, newPanel, newProject, newScene, normalizeProject, totalDuration, type Panel, type Project } from "./model";
import { Outline } from "./Outline";
import { autosave, baseName, confirmAsk, fileToDataURL, isTauri, loadAutosave, openText, pickFile, saveAs, saveManyToFolder, setWindowTitle, writeBytes } from "./platform";
import { makeCanvas, panelAtTime } from "./render";
import { store, useProject, useStoreTick } from "./store";
import { Timeline } from "./Timeline";

const ONION_KEY = "storyboard.onion";
function loadOnion(): OnionSettings {
  const d: OnionSettings = { enabled: false, before: 1, after: 1, opacity: 0.3 };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(ONION_KEY) ?? "{}") };
  } catch {
    return d;
  }
}

const COLORS = ["#1b1b1b", "#5a5a5a", "#2f6fd6", "#d9472b", "#2e9e5b", "#f2b134"];
const PROJECT_FILTER = { name: "絵コンテ（StoryBoard）", extensions: ["sbd"] };

export function App() {
  const project = useProject();
  const tick = useStoreTick();
  const flat = useMemo(() => flatten(project), [project]);
  const [selectedId, setSelectedId] = useState(() => flat[0].panel.id);
  const [time, setTimeState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preview, setPreview] = useState(false);
  const [loop, setLoop] = useState(false);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(6);
  const [onion, setOnionState] = useState<OnionSettings>(loadOnion);
  const setOnion = (patch: Partial<OnionSettings>) =>
    setOnionState((o) => {
      const n = { ...o, ...patch };
      localStorage.setItem(ONION_KEY, JSON.stringify(n));
      return n;
    });
  const [camKey, setCamKey] = useState<CamKey>("start");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<{ label: string; ratio: number } | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const sel = flat.find((f) => f.panel.id === selectedId) ?? flat[0];
  useEffect(() => {
    if (!flat.some((f) => f.panel.id === selectedId)) setSelectedId(flat[Math.min(flat.length - 1, sel?.index ?? 0)].panel.id);
  }, [flat, selectedId, sel]);

  const say = useCallback((m: string) => {
    setStatus(m);
    window.clearTimeout((say as unknown as { t?: number }).t);
    (say as unknown as { t?: number }).t = window.setTimeout(() => setStatus(""), 6000);
  }, []);

  // ---- 選択と時刻 ----
  const select = (id: string) => {
    setSelectedId(id);
    const f = flat.find((x) => x.panel.id === id);
    if (f && !playing) setTimeState(f.start);
  };
  const setTime = (t: number) => {
    setTimeState(t);
    const f = panelAtTime(flat, t);
    if (f) setSelectedId(f.panel.id);
  };

  // ---- 再生 ----
  const total = totalDuration(project);
  const playRef = useRef({ t0: 0, from: 0, raf: 0 });
  const stop = useCallback(() => {
    cancelAnimationFrame(playRef.current.raf);
    audioRef.current?.pause();
    setPlaying(false);
  }, []);
  const play = () => {
    if (playing) return stop();
    const from = time >= total - 0.01 ? 0 : time;
    playRef.current = { t0: performance.now(), from, raf: 0 };
    setPlaying(true);
    const a = audioRef.current;
    if (a && project.audio) {
      a.currentTime = from + project.audio.offset;
      a.play().catch(() => {});
    }
    const tick = () => {
      const st = playRef.current;
      let t = st.from + (performance.now() - st.t0) / 1000;
      if (t >= total) {
        if (loop) {
          playRef.current = { t0: performance.now(), from: 0, raf: 0 };
          if (a && project.audio) a.currentTime = project.audio.offset;
          t = 0;
        } else {
          setTime(total);
          stop();
          return;
        }
      }
      setTime(t);
      playRef.current.raf = requestAnimationFrame(tick);
    };
    playRef.current.raf = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(playRef.current.raf), []);

  // ---- 音声 ----
  useEffect(() => {
    if (!project.audio?.src) {
      audioRef.current = null;
      setAudioDuration(0);
      return;
    }
    const a = new Audio(project.audio.src);
    a.onloadedmetadata = () => setAudioDuration(a.duration);
    audioRef.current = a;
    return () => a.pause();
  }, [project.audio?.src]);

  // ---- コマ割り ----
  /** 選んでいるパネルのすぐ後ろに入れて、それを選ぶ */
  const insertPanelAfterSelected = (pn: Panel) => {
    store.update((p) => mapCut(p, sel.cut.id, (c) => ({ ...c, panels: c.panels.flatMap((x) => (x.id === sel.panel.id ? [x, pn] : [x])) })));
    select(pn.id);
  };
  const addPanel = () => insertPanelAfterSelected(newPanel(sel.panel.duration));
  const dupPanel = () => insertPanelAfterSelected(clonePanel(sel.panel));
  const addCut = () => {
    const c = newCut(String(sel.cutNumber + 1));
    store.update((p) => mapScene(p, sel.scene.id, (s) => ({ ...s, cuts: s.cuts.flatMap((x) => (x.id === sel.cut.id ? [x, c] : [x])) })));
    select(c.panels[0].id);
  };
  const addScene = () => {
    const s = newScene(`シーン${project.scenes.length + 1}`);
    store.update((p) => ({ ...p, scenes: p.scenes.flatMap((x) => (x.id === sel.scene.id ? [x, s] : [x])) }));
    select(s.cuts[0].panels[0].id);
  };
  const deletePanel = () => {
    if (flat.length <= 1) return say("最後の1枚は消せません");
    store.update((p) => removePanel(p, sel.panel.id));
    say("パネルを削除しました（Ctrl+Z で戻せます）");
  };
  const deleteCut = () => {
    if (flat.length <= sel.cut.panels.length) return say("最後のカットは消せません");
    store.update((p) => {
      const q = mapScene(p, sel.scene.id, (s) => ({ ...s, cuts: s.cuts.filter((c) => c.id !== sel.cut.id) }));
      return { ...q, scenes: q.scenes.filter((s) => s.cuts.length) };
    });
    say("カットを削除しました（Ctrl+Z で戻せます）");
  };
  const deleteScene = () => {
    if (project.scenes.length <= 1) return say("最後のシーンは消せません");
    store.update((p) => ({ ...p, scenes: p.scenes.filter((s) => s.id !== sel.scene.id) }));
    say("シーンを削除しました（Ctrl+Z で戻せます）");
  };
  const go = (d: number) => {
    const f = flat[Math.max(0, Math.min(flat.length - 1, sel.index + d))];
    select(f.panel.id);
  };
  /** カット／シーンの先頭パネルへ移動（d=-1 前、+1 次） */
  const goGroup = (key: "cut" | "scene", d: number) => {
    const heads = flat.filter((f, i) => i === 0 || f[key].id !== flat[i - 1][key].id);
    const cur = heads.findIndex((f) => f[key].id === sel[key].id);
    const t = heads[Math.max(0, Math.min(heads.length - 1, cur + d))];
    if (t) select(t.panel.id);
  };

  // ---- 画像の取り込み ----
  const importImageFile = async (file: File) => {
    const url = await fileToDataURL(file);
    const img = new Image();
    await new Promise((r, j) => ((img.onload = r), (img.onerror = j), (img.src = url)));
    const c = makeCanvas();
    const k = Math.min(STAGE_W / img.width, STAGE_H / img.height);
    const w = img.width * k;
    const h = img.height * k;
    c.getContext("2d")!.drawImage(img, (STAGE_W - w) / 2, (STAGE_H - h) / 2, w, h);
    const layer = { ...newLayer(file.name.replace(/\.[^.]+$/, "")), src: c.toDataURL("image/png") };
    store.update((p) =>
      mapCut(p, sel.cut.id, (cut) => ({
        ...cut,
        panels: cut.panels.map((pn) => (pn.id === sel.panel.id ? insertLayerAfterActive(pn, layer) : pn)),
      })),
    );
    say(`画像「${file.name}」を新しいレイヤーに取り込みました`);
  };
  const importImage = async () => {
    const f = await pickFile("image/*");
    if (f) await importImageFile(f);
  };

  const importAudio = async () => {
    const f = await pickFile("audio/*");
    if (!f) return;
    const src = await fileToDataURL(f);
    store.update((p) => ({ ...p, audio: { name: f.name, src, offset: 0 } }));
    say(`音声「${f.name}」を読み込みました`);
  };

  // ---- ファイル ----
  const doSave = async (as = false) => {
    const json = JSON.stringify(store.project);
    const bytes = new TextEncoder().encode(json);
    try {
      let path = store.path;
      if (as || !path || !isTauri) {
        path = await saveAs(`${safeName(project.title)}.sbd`, bytes, PROJECT_FILTER, "application/json");
        if (!path) return;
      } else await writeBytes(path, bytes);
      store.markSaved(path);
      say(`保存しました：${path}`);
    } catch (e) {
      say(`保存できませんでした：${e}`);
    }
  };
  /** プロジェクトを丸ごと入れ替えて、先頭のパネルから始める */
  const showProject = (p: Project, path: string | null) => {
    store.replace(p, path);
    stop();
    setSelectedId(flatten(p)[0].panel.id);
    setTimeState(0);
  };
  const doOpen = async () => {
    if (store.dirty && !(await confirmAsk("保存していない変更があります。開くと失われます。続けますか？"))) return;
    try {
      const r = await openText(PROJECT_FILTER);
      if (!r) return;
      showProject(normalizeProject(JSON.parse(r.text)), r.path);
      say(`開きました：${r.path}`);
    } catch (e) {
      say(`開けませんでした：${e}`);
    }
  };
  const doNew = async () => {
    if (store.dirty && !(await confirmAsk("保存していない変更があります。新しく作ると失われます。続けますか？"))) return;
    showProject(newProject(), null);
  };

  // ---- 書き出し ----
  const run = async (label: string, fn: () => Promise<string | null>) => {
    stop();
    setBusy({ label, ratio: 0 });
    try {
      const where = await fn();
      if (where) say(`${label}：${where}`);
    } catch (e) {
      console.error(e);
      say(`${label}に失敗しました：${e}`);
    } finally {
      setBusy(null);
    }
  };
  const exportPDF = () =>
    run("絵コンテPDFを書き出しました", async () => {
      const bytes = await exportSheetPDF(store.project);
      return saveAs(`${safeName(project.title)}_絵コンテ.pdf`, bytes, { name: "PDF", extensions: ["pdf"] }, "application/pdf");
    });
  const exportPNG = () =>
    run("絵コンテ画像を書き出しました", async () => {
      const files = await exportSheetPNGs(store.project);
      return saveManyToFolder(files);
    });
  const exportVideo = () =>
    run("アニマティクス動画を書き出しました", async () => {
      const r = await exportAnimatic(store.project, (ratio) => setBusy({ label: "動画を作っています", ratio }));
      return saveAs(`${safeName(project.title)}_アニマティクス.${r.ext}`, r.bytes, { name: "動画", extensions: [r.ext] }, r.ext === "mp4" ? "video/mp4" : "video/webm");
    });

  // ---- 自動保存・起動時の復元・タイトル ----
  useEffect(() => {
    loadAutosave()
      .then((json) => {
        if (!json) return;
        const saved = JSON.parse(json) as { path: string | null; dirty: boolean; project: unknown };
        const p = normalizeProject(saved.project);
        store.replace(p, saved.path);
        store.dirty = saved.dirty;
        setSelectedId(flatten(p)[0].panel.id);
        say("前回の続きを開きました");
      })
      .catch((e) => say(`前回の続きを開けませんでした：${e}`));
  }, [say]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      autosave(JSON.stringify({ path: store.path, dirty: store.dirty, project })).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(t);
    // 保存した（path・dirty が変わった）ときも控えを書き直す
  }, [project, tick]);
  const title = `${store.dirty ? "* " : ""}${project.title}${store.path ? ` — ${baseName(store.path)}` : ""} | コマ帳 StoryBoard`;
  useEffect(() => {
    document.title = title;
    setWindowTitle(title);
  }, [title]);

  // ---- キーボード（割り当ては hotkeys.ts / 設定画面で変えられる） ----
  const [settingsOpen, setSettingsOpen] = useState(false);
  const bindings = useBindings();
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;
  const settingsOpenRef = useRef(false);
  settingsOpenRef.current = settingsOpen;

  const actions: Record<ActionId, () => void> = {
    play, loop: () => setLoop((v) => !v), preview: () => setPreview((v) => !v),
    prevPanel: () => go(-1), nextPanel: () => go(1),
    prevCut: () => goGroup("cut", -1), nextCut: () => goGroup("cut", 1),
    prevScene: () => goGroup("scene", -1), nextScene: () => goGroup("scene", 1),
    firstPanel: () => select(flat[0].panel.id), lastPanel: () => select(flat[flat.length - 1].panel.id),
    toolPen: () => setTool("pen"), toolEraser: () => setTool("eraser"), toolCamera: () => setTool("camera"),
    onion: () => setOnion({ enabled: !onion.enabled }),
    sizeDown: () => setSize((s) => Math.max(1, s - 1)), sizeUp: () => setSize((s) => Math.min(80, s + 1)),
    camStart: () => (setTool("camera"), setCamKey("start")), camEnd: () => (setTool("camera"), setCamKey("end")),
    addPanel, addCut, addScene, dupPanel,
    movePanelBack: () => store.update((p) => movePanel(p, sel.panel.id, -1)),
    movePanelFwd: () => store.update((p) => movePanel(p, sel.panel.id, 1)),
    delPanel: deletePanel, delCut: deleteCut, delScene: deleteScene,
    undo: () => store.undo(), redo: () => store.redo(),
    new: () => void doNew(), open: () => void doOpen(), save: () => void doSave(false), saveAs: () => void doSave(true),
    importImage: () => void importImage(), importAudio: () => void importAudio(),
    exportPDF: () => void exportPDF(), exportPNG: () => void exportPNG(), exportVideo: () => void exportVideo(),
    openSettings: () => setSettingsOpen(true),
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (settingsOpenRef.current) return; // 設定画面のあいだは設定画面がキーを受ける
      const tag = (e.target as HTMLElement).tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      const id = findAction(e, bindingsRef.current, typing);
      if (!id) return;
      e.preventDefault();
      actionsRef.current[id]();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // テスト・確認用に中身を覗けるようにしておく
  (window as unknown as { __sb: unknown }).__sb = { store, flatten };

  const previewTime = playing || preview ? time : null;
  const onionPanels: OnionPanel[] = [];
  for (let d = 1; d <= onion.before; d++) if (flat[sel.index - d]) onionPanels.push({ panel: flat[sel.index - d].panel, offset: -d });
  for (let d = 1; d <= onion.after; d++) if (flat[sel.index + d]) onionPanels.push({ panel: flat[sel.index + d].panel, offset: d });

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">コマ帳</div>
        <input className="title" value={project.title} onChange={(e) => store.update((p) => ({ ...p, title: e.target.value }), "title")} onBlur={() => store.endMerge()} data-testid="title" />
        <div className="group">
          <button onClick={doNew}>新規</button>
          <button onClick={doOpen}>開く</button>
          <button onClick={() => doSave(false)} data-testid="save">保存</button>
          <button onClick={() => doSave(true)}>別名で保存</button>
          <button onClick={() => setSettingsOpen(true)} data-testid="hotkey-open">ホットキー{hint(bindings.openSettings)}</button>
        </div>
        <div className="group">
          <button onClick={() => store.undo()} disabled={!store.canUndo} data-testid="undo">元に戻す</button>
          <button onClick={() => store.redo()} disabled={!store.canRedo}>やり直す</button>
        </div>
        <div className="group">
          <span className="glabel">書き出し</span>
          <button onClick={exportPDF} data-testid="export-pdf">PDF</button>
          <button onClick={exportPNG} data-testid="export-png">画像</button>
          <button onClick={exportVideo} data-testid="export-video">動画</button>
        </div>
        <div className="group">
          <label>
            fps
            <select value={project.fps} onChange={(e) => store.update((p) => ({ ...p, fps: +e.target.value }))}>
              {[12, 24, 30].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          {project.audio ? <button onClick={() => store.update((p) => ({ ...p, audio: null }))}>音声を外す</button> : <button onClick={importAudio}>音声を読み込む</button>}
        </div>
      </header>

      <aside className="left">
        <div className="left-tools">
          <button onClick={addPanel} data-testid="add-panel">+ パネル</button>
          <button onClick={addCut} data-testid="add-cut">+ カット</button>
          <button onClick={addScene} data-testid="add-scene">+ シーン</button>
          <button onClick={dupPanel}>複製</button>
        </div>
        <div className="left-tools">
          <button onClick={() => store.update((p) => movePanel(p, sel.panel.id, -1))}>パネルを前へ</button>
          <button onClick={() => store.update((p) => movePanel(p, sel.panel.id, 1))}>パネルを後へ</button>
        </div>
        <div className="left-tools danger">
          <button onClick={deletePanel} data-testid="del-panel">パネル削除</button>
          <button onClick={deleteCut}>カット削除</button>
          <button onClick={deleteScene}>シーン削除</button>
        </div>
        <Outline project={project} selectedId={sel.panel.id} onSelect={select} />
      </aside>

      <main className="center">
        <div className="toolbar">
          <div className="seg">
            {(
              [
                ["pen", `ペン${hint(bindings.toolPen)}`],
                ["eraser", `消しゴム${hint(bindings.toolEraser)}`],
                ["camera", `カメラ${hint(bindings.toolCamera)}`],
              ] as const
            ).map(([t, l]) => (
              <button key={t} className={tool === t ? "on" : ""} onClick={() => setTool(t)} data-testid={`tool-${t}`}>
                {l}
              </button>
            ))}
          </div>
          <label>
            太さ
            <input type="range" min={1} max={80} value={size} onChange={(e) => setSize(+e.target.value)} />
            <span className="num">{size}</span>
          </label>
          <div className="swatches">
            {COLORS.map((c) => (
              <button key={c} className={"sw" + (color === c ? " on" : "")} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
            ))}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="色を選ぶ" />
          </div>
          <div className="onion" data-testid="onion">
            <label className="switch">
              <input type="checkbox" checked={onion.enabled} onChange={(e) => setOnion({ enabled: e.target.checked })} data-testid="onion-toggle" />
              オニオンスキン{hint(bindings.onion)}
            </label>
            {onion.enabled && (
              <>
                <label>
                  <span style={{ color: ONION_COLOR.before }}>前</span>
                  <select value={onion.before} onChange={(e) => setOnion({ before: +e.target.value })} data-testid="onion-before">
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span style={{ color: ONION_COLOR.after }}>後</span>
                  <select value={onion.after} onChange={(e) => setOnion({ after: +e.target.value })} data-testid="onion-after">
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  濃さ
                  <input type="range" min={0.1} max={0.8} step={0.05} value={onion.opacity} onChange={(e) => setOnion({ opacity: +e.target.value })} />
                </label>
              </>
            )}
          </div>
          <span className="spacer" />
          <label className="switch">
            <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} data-testid="preview" />
            カメラ込みで見る{hint(bindings.preview)}
          </label>
          <button className="play" onClick={play} data-testid="play">
            {playing ? "停止" : "再生"}
          </button>
          <label className="switch">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
            くり返し
          </label>
        </div>
        <Editor
          panel={sel.panel}
          onionPanels={onionPanels}
          tool={tool}
          color={color}
          size={size}
          onion={onion}
          camKey={camKey}
          setCamKey={setCamKey}
          previewTime={previewTime}
          flat={flat}
          onDropImage={importImageFile}
        />
      </main>

      <aside className="right">
        <Inspector f={sel} fps={project.fps} camKey={camKey} setCamKey={setCamKey} onImportImage={importImage} />
      </aside>

      <footer className="bottom">
        <Timeline project={project} flat={flat} time={time} setTime={setTime} selectedId={sel.panel.id} onSelect={select} playing={playing} audioDuration={audioDuration} />
      </footer>

      <div className="status" data-testid="status">
        {status}
      </div>
      {settingsOpen && <HotkeySettings onClose={() => setSettingsOpen(false)} />}
      {busy && (
        <div className="busy">
          <div>
            <p>{busy.label}…</p>
            <progress value={busy.ratio} max={1} />
          </div>
        </div>
      )}
    </div>
  );
}

function removePanel(p: Project, panelId: string): Project {
  const scenes = p.scenes
    .map((s) => ({ ...s, cuts: s.cuts.map((c) => ({ ...c, panels: c.panels.filter((x) => x.id !== panelId) })).filter((c) => c.panels.length) }))
    .filter((s) => s.cuts.length);
  return { ...p, scenes };
}

