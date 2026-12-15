// 下側：タイムライン。パネルの尺（右端をドラッグ）、並べ替え（ドラッグ）、再生位置。
import { useEffect, useRef, useState } from "react";
import { formatTime, mapPanel, movePanelTo, totalDuration, type FlatPanel, type Project } from "./model";
import { store } from "./store";
import { Thumb } from "./Outline";

type Props = {
  project: Project;
  flat: FlatPanel[];
  time: number;
  setTime: (t: number) => void;
  selectedId: string;
  onSelect: (id: string) => void;
  playing: boolean;
  audioDuration: number;
};

const HEAD = 70;

export function Timeline({ project, flat, time, setTime, selectedId, onSelect, playing, audioDuration }: Props) {
  const [pps, setPps] = useState(80); // 1秒あたりの px
  const scroller = useRef<HTMLDivElement>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const total = totalDuration(project);
  const fps = project.fps;
  const width = Math.max(total, audioDuration ? audioDuration - (project.audio?.offset ?? 0) : 0) * pps + 400;

  // 再生中は再生位置が見えるようにスクロール
  useEffect(() => {
    const el = scroller.current;
    if (!el || !playing) return;
    const x = time * pps + HEAD;
    if (x > el.scrollLeft + el.clientWidth - 60 || x < el.scrollLeft + HEAD) el.scrollLeft = x - HEAD - 40;
  }, [time, playing, pps]);

  const xToTime = (clientX: number) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + el.scrollLeft - HEAD) / pps);
  };

  // 目盛りをドラッグして位置を動かす
  const onRulerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const seek = (ev: { clientX: number }) => setTime(Math.min(total, xToTime(ev.clientX)));
    seek(e);
    const move = (ev: PointerEvent) => seek(ev);
    const upFn = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", upFn);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", upFn);
  };

  // 右端で尺を変える
  const onTrimDown = (e: React.PointerEvent, f: FlatPanel) => {
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    const d0 = f.panel.duration;
    const key = `trim:${f.panel.id}:${Date.now()}`;
    const move = (ev: PointerEvent) => {
      const d = Math.max(1 / fps, Math.round((d0 + (ev.clientX - x0) / pps) * fps) / fps);
      store.update((p) => mapPanel(p, f.panel.id, (pn) => ({ ...pn, duration: d })), key);
    };
    const upFn = () => {
      store.endMerge();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", upFn);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", upFn);
  };

  // 本体をドラッグして並べ替え
  const onBlockDown = (e: React.PointerEvent, f: FlatPanel) => {
    if (e.button !== 0) return;
    onSelect(f.panel.id);
    const x0 = e.clientX;
    let moved = false;
    let target: number | null = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 6) return;
      moved = true;
      const t = xToTime(ev.clientX);
      let idx = flat.length;
      for (const g of flat)
        if (t < (g.start + g.end) / 2) {
          idx = g.index;
          break;
        }
      target = idx;
      setDropAt(idx);
    };
    const upFn = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", upFn);
      setDropAt(null);
      if (moved && target !== null) store.update((p) => movePanelTo(p, f.panel.id, target!));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", upFn);
  };

  // 音声の開始位置をずらす
  const onAudioDown = (e: React.PointerEvent) => {
    const x0 = e.clientX;
    const o0 = project.audio?.offset ?? 0;
    const key = `aoff:${Date.now()}`;
    const move = (ev: PointerEvent) => {
      const off = Math.max(0, o0 - (ev.clientX - x0) / pps);
      store.update((p) => (p.audio ? { ...p, audio: { ...p.audio, offset: Math.round(off * 100) / 100 } } : p), key);
    };
    const upFn = () => {
      store.endMerge();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", upFn);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", upFn);
  };

  // シーン・カットのまとまり
  const groups = (key: "scene" | "cut") => {
    const out: { id: string; label: string; start: number; end: number }[] = [];
    for (const f of flat) {
      const id = key === "scene" ? f.scene.id : f.cut.id;
      const last = out[out.length - 1];
      if (last && last.id === id) last.end = f.end;
      else out.push({ id, label: key === "scene" ? f.scene.name : `C${f.cutNumber}`, start: f.start, end: f.end });
    }
    return out;
  };

  const ticks: number[] = [];
  const step = pps >= 60 ? 1 : pps >= 25 ? 2 : 5;
  for (let s = 0; s <= total + 5; s += step) ticks.push(s);

  return (
    <div className="timeline">
      <div className="tl-tools">
        <span className="time" data-testid="time">
          {formatTime(time, fps)} / {formatTime(total, fps)}
        </span>
        <label>
          拡大
          <input type="range" min={20} max={240} value={pps} onChange={(e) => setPps(+e.target.value)} />
        </label>
      </div>
      <div className="tl-scroll" ref={scroller}>
        <div className="tl-inner" style={{ width }}>
          <div className="tl-row ruler" onPointerDown={onRulerDown}>
            <span className="tl-label">秒</span>
            {ticks.map((s) => (
              <span key={s} className="tick" style={{ left: HEAD + s * pps }}>
                {s}
              </span>
            ))}
          </div>
          <div className="tl-row groups">
            <span className="tl-label">シーン</span>
            {groups("scene").map((g) => (
              <span key={g.id} className="grp scene" style={{ left: HEAD + g.start * pps, width: (g.end - g.start) * pps }}>
                {g.label}
              </span>
            ))}
          </div>
          <div className="tl-row groups">
            <span className="tl-label">カット</span>
            {groups("cut").map((g) => (
              <span key={g.id} className="grp cut" style={{ left: HEAD + g.start * pps, width: (g.end - g.start) * pps }}>
                {g.label}
              </span>
            ))}
          </div>
          <div className="tl-row panels">
            <span className="tl-label">パネル</span>
            {flat.map((f) => (
              <div
                key={f.panel.id}
                className={"tl-block" + (f.panel.id === selectedId ? " selected" : "") + (f.panel.transition === "fade" ? " fade" : "")}
                style={{ left: HEAD + f.start * pps, width: f.panel.duration * pps }}
                onPointerDown={(e) => onBlockDown(e, f)}
                data-testid="tl-block"
              >
                <Thumb panel={f.panel} width={72} />
                <span className="bl-label">
                  {f.panel.duration.toFixed(1)}s{f.panel.camera.enabled ? " CAM" : ""}
                </span>
                <span className="trim" onPointerDown={(e) => onTrimDown(e, f)} title="ドラッグで尺を変える" data-testid="trim" />
              </div>
            ))}
            {dropAt !== null && <span className="drop-mark" style={{ left: HEAD + (dropAt < flat.length ? flat[dropAt].start : total) * pps }} />}
          </div>
          <div className="tl-row audio">
            <span className="tl-label">音声</span>
            {project.audio && audioDuration > 0 && (
              <div className="audio-bar" style={{ left: HEAD - project.audio.offset * pps, width: audioDuration * pps }} onPointerDown={onAudioDown} title="ドラッグで音の開始位置をずらす">
                {project.audio.name}（{project.audio.offset.toFixed(2)}秒目から）
              </div>
            )}
          </div>
          <div className="playhead" style={{ left: HEAD + time * pps }} />
        </div>
      </div>
    </div>
  );
}
