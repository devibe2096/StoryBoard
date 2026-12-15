// 左側：シーン → カット → パネルの一覧（コマ割り）。
import { memo, useEffect, useRef, useState } from "react";
import { cutDuration, flatten, mapCut, mapScene, moveCut, moveScene, type Panel, type Project } from "./model";
import { drawThumb, layersVersion, onLayersLoaded } from "./render";
import { store } from "./store";

export const Thumb = memo(function Thumb({ panel, width }: { panel: Panel; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [v, setV] = useState(layersVersion());
  useEffect(() => onLayersLoaded(() => setV(layersVersion())), []);
  useEffect(() => {
    if (ref.current) drawThumb(ref.current, panel);
  }, [panel, v]);
  const h = Math.round((width * 9) / 16);
  return <canvas ref={ref} width={width * 2} height={h * 2} style={{ width, height: h }} className="thumb" />;
});

type Props = {
  project: Project;
  selectedId: string;
  onSelect: (panelId: string) => void;
};

export function Outline({ project, selectedId, onSelect }: Props) {
  const flat = flatten(project);
  const sel = flat.find((f) => f.panel.id === selectedId);
  const [editing, setEditing] = useState<string | null>(null);

  const rename = (kind: "scene" | "cut", id: string, name: string) => {
    store.update((p) => (kind === "scene" ? mapScene(p, id, (s) => ({ ...s, name })) : mapCut(p, id, (c) => ({ ...c, name }))));
    setEditing(null);
  };

  let cutNo = 0;
  return (
    <div className="outline">
      {project.scenes.map((scene) => (
        <section key={scene.id} className={"scene" + (sel?.scene.id === scene.id ? " current" : "")}>
          <header className="scene-head">
            {editing === scene.id ? (
              <input autoFocus defaultValue={scene.name} onBlur={(e) => rename("scene", scene.id, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            ) : (
              <span className="scene-name" onDoubleClick={() => setEditing(scene.id)} title="ダブルクリックで名前を変える">
                {scene.name}
              </span>
            )}
            <span className="mini-btns">
              <button onClick={() => store.update((p) => moveScene(p, scene.id, -1))} title="シーンを前へ">前へ</button>
              <button onClick={() => store.update((p) => moveScene(p, scene.id, 1))} title="シーンを後へ">後へ</button>
            </span>
          </header>
          {scene.cuts.map((cut) => {
            cutNo++;
            return (
              <div key={cut.id} className={"cut" + (sel?.cut.id === cut.id ? " current" : "")}>
                <div className="cut-head">
                  <b>C{cutNo}</b>
                  {editing === cut.id ? (
                    <input autoFocus defaultValue={cut.name} onBlur={(e) => rename("cut", cut.id, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
                  ) : (
                    <span className="cut-name" onDoubleClick={() => setEditing(cut.id)} title="ダブルクリックでメモ名を変える">
                      {cut.name !== String(cutNo) ? cut.name : ""}
                    </span>
                  )}
                  <span className="dur">{cutDuration(cut).toFixed(1)}秒</span>
                  <span className="mini-btns">
                    <button onClick={() => store.update((p) => moveCut(p, cut.id, -1))} title="カットを前へ">前へ</button>
                    <button onClick={() => store.update((p) => moveCut(p, cut.id, 1))} title="カットを後へ">後へ</button>
                  </span>
                </div>
                <div className="panels">
                  {cut.panels.map((pn, i) => (
                    <button key={pn.id} className={"panel-item" + (pn.id === selectedId ? " selected" : "")} onClick={() => onSelect(pn.id)} data-testid="panel-item">
                      <Thumb panel={pn} width={92} />
                      <span className="pi-label">
                        {i + 1}
                        <small>{pn.duration.toFixed(1)}s</small>
                        {pn.camera.enabled && <small className="tag">CAM</small>}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
