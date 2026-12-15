// 右側：パネルのメモ（セリフ・ト書き・秒数）、レイヤー、カメラ。
import { STAGE_H, STAGE_W, fullCam, mapPanel, newLayer, type Cam, type Easing, type FlatPanel, type Panel, type Transition } from "./model";
import { store } from "./store";
import type { CamKey } from "./Editor";
import { Thumb } from "./Outline";

type Props = {
  f: FlatPanel;
  fps: number;
  camKey: CamKey;
  setCamKey: (k: CamKey) => void;
  onImportImage: () => void;
};

function up(panelId: string, fn: (p: Panel) => Panel, merge?: string) {
  store.update((p) => mapPanel(p, panelId, fn), merge);
}

export function Inspector({ f, fps, camKey, setCamKey, onImportImage }: Props) {
  const pn = f.panel;
  const text = (field: "dialogue" | "action" | "notes") => ({
    value: pn[field],
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => up(pn.id, (x) => ({ ...x, [field]: e.target.value }), `text:${pn.id}:${field}`),
    onBlur: () => store.endMerge(),
  });

  const setDuration = (v: number) => {
    if (!Number.isFinite(v)) return;
    const d = Math.max(1 / fps, Math.round(v * fps) / fps);
    up(pn.id, (x) => ({ ...x, duration: d }), `dur:${pn.id}`);
  };

  return (
    <div className="inspector">
      <section>
        <h3>
          シーン「{f.scene.name}」 カット{f.cutNumber} ・ パネル{f.panelIndex + 1}
        </h3>
        <div className="row">
          <label>
            秒数
            <input type="number" step={0.1} min={0.1} value={Number(pn.duration.toFixed(3))} onChange={(e) => setDuration(parseFloat(e.target.value))} onBlur={() => store.endMerge()} data-testid="duration" />
          </label>
          <span className="muted">= {Math.round(pn.duration * fps)} コマ</span>
          <label>
            入り方
            <select value={pn.transition} onChange={(e) => up(pn.id, (x) => ({ ...x, transition: e.target.value as Transition }))}>
              <option value="cut">カット（切り替え）</option>
              <option value="fade">ディゾルブ（重ねて切り替え）</option>
            </select>
          </label>
        </div>
        <label className="block">
          セリフ
          <textarea rows={3} {...text("dialogue")} placeholder="例）A「どこへ行くの？」" data-testid="dialogue" />
        </label>
        <label className="block">
          ト書き・内容
          <textarea rows={3} {...text("action")} placeholder="例）振り向くA。背景に夕日" data-testid="action" />
        </label>
        <label className="block">
          メモ
          <textarea rows={2} {...text("notes")} placeholder="効果音・演出メモなど" />
        </label>
      </section>

      <section>
        <h3>
          レイヤー
          <span className="mini-btns">
            <button onClick={() => up(pn.id, (x) => addLayer(x))}>+ 追加</button>
            <button onClick={onImportImage} data-testid="import-image">画像を取り込む</button>
          </span>
        </h3>
        <ul className="layers">
          {[...pn.layers].reverse().map((l) => (
            <li key={l.id} className={l.id === pn.activeLayerId ? "active" : ""} onClick={() => up(pn.id, (x) => ({ ...x, activeLayerId: l.id }))}>
              <label className="vis" onClick={(e) => e.stopPropagation()} title="表示">
                <input type="checkbox" checked={l.visible} onChange={(e) => up(pn.id, (x) => ({ ...x, layers: x.layers.map((y) => (y.id === l.id ? { ...y, visible: e.target.checked } : y)) }))} />
              </label>
              <input
                className="lname"
                value={l.name}
                onChange={(e) => up(pn.id, (x) => ({ ...x, layers: x.layers.map((y) => (y.id === l.id ? { ...y, name: e.target.value } : y)) }), `lname:${l.id}`)}
                onBlur={() => store.endMerge()}
              />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={l.opacity}
                title={`不透明度 ${Math.round(l.opacity * 100)}%`}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => up(pn.id, (x) => ({ ...x, layers: x.layers.map((y) => (y.id === l.id ? { ...y, opacity: +e.target.value } : y)) }), `lop:${l.id}`)}
                onPointerUp={() => store.endMerge()}
              />
              <span className="mini-btns">
                <button title="上へ" onClick={(e) => (e.stopPropagation(), up(pn.id, (x) => moveLayer(x, l.id, 1)))}>上</button>
                <button title="下へ" onClick={(e) => (e.stopPropagation(), up(pn.id, (x) => moveLayer(x, l.id, -1)))}>下</button>
                <button
                  title="削除"
                  disabled={pn.layers.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    up(pn.id, (x) => removeLayer(x, l.id));
                  }}
                >
                  削除
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="row">
          <button onClick={() => up(pn.id, (x) => ({ ...x, layers: x.layers.map((y) => (y.id === x.activeLayerId ? { ...y, src: "" } : y)) }))}>このレイヤーを消す</button>
        </div>
      </section>

      <section>
        <h3>
          カメラ
          <label className="switch">
            <input type="checkbox" checked={pn.camera.enabled} onChange={(e) => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, enabled: e.target.checked } }))} data-testid="cam-enabled" />
            使う
          </label>
        </h3>
        <div className="seg">
          <button className={camKey === "start" ? "on start" : ""} onClick={() => setCamKey("start")}>開始の枠</button>
          <button className={camKey === "end" ? "on end" : ""} onClick={() => setCamKey("end")}>終了の枠</button>
        </div>
        <CamFields cam={pn.camera[camKey]} onChange={(c) => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, enabled: true, [camKey]: c } }), `camf:${pn.id}:${camKey}`)} />
        <div className="row">
          <label>
            動き方
            <select value={pn.camera.easing} onChange={(e) => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, easing: e.target.value as Easing } }))}>
              <option value="ease">なめらか</option>
              <option value="linear">一定の速さ</option>
              <option value="easeIn">だんだん速く</option>
              <option value="easeOut">だんだん遅く</option>
            </select>
          </label>
        </div>
        <div className="presets">
          {PRESETS.map((pr) => (
            <button key={pr.name} onClick={() => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, enabled: true, start: pr.start(), end: pr.end() } }))}>
              {pr.name}
            </button>
          ))}
          <button onClick={() => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, start: { ...x.camera.end }, end: { ...x.camera.start } } }))}>開始と終了を入れ替え</button>
          <button onClick={() => up(pn.id, (x) => ({ ...x, camera: { ...x.camera, enabled: false, start: fullCam(), end: fullCam() } }))}>リセット</button>
        </div>
        <p className="hint">「カメラ」道具で枠をドラッグ＝移動、角をドラッグ／ホイール＝ズーム。</p>
      </section>

      <section className="mini-preview">
        <h3>このパネル</h3>
        <Thumb panel={pn} width={240} />
      </section>
    </div>
  );
}

function CamFields({ cam, onChange }: { cam: Cam; onChange: (c: Cam) => void }) {
  const num = (k: keyof Cam, step: number, label: string, conv = (v: number) => v, inv = (v: number) => v) => (
    <label>
      {label}
      <input type="number" step={step} value={Number(conv(cam[k]).toFixed(2))} onChange={(e) => Number.isFinite(+e.target.value) && onChange({ ...cam, [k]: inv(+e.target.value) })} onBlur={() => store.endMerge()} />
    </label>
  );
  return (
    <div className="camfields">
      {num("x", 10, "横")}
      {num("y", 10, "縦")}
      {num("zoom", 0.05, "倍率")}
      {num("rot", 1, "回転°")}
    </div>
  );
}

const C = (x: number, y: number, zoom: number, rot = 0): Cam => ({ x, y, zoom, rot });
const W = STAGE_W;
const H = STAGE_H;
const PRESETS: { name: string; start: () => Cam; end: () => Cam }[] = [
  { name: "寄り（T.U.）", start: () => C(W / 2, H / 2, 1), end: () => C(W / 2, H / 2, 1.6) },
  { name: "引き（T.B.）", start: () => C(W / 2, H / 2, 1.6), end: () => C(W / 2, H / 2, 1) },
  { name: "左→右 PAN", start: () => C(W * 0.32, H / 2, 1.5), end: () => C(W * 0.68, H / 2, 1.5) },
  { name: "右→左 PAN", start: () => C(W * 0.68, H / 2, 1.5), end: () => C(W * 0.32, H / 2, 1.5) },
  { name: "下→上 PAN", start: () => C(W / 2, H * 0.66, 1.5), end: () => C(W / 2, H * 0.34, 1.5) },
  { name: "傾け", start: () => C(W / 2, H / 2, 1.15, 0), end: () => C(W / 2, H / 2, 1.15, 8) },
];

function addLayer(p: Panel): Panel {
  const l = newLayer(`レイヤー${p.layers.length + 1}`);
  const i = p.layers.findIndex((x) => x.id === p.activeLayerId);
  const layers = p.layers.slice();
  layers.splice(i + 1, 0, l);
  return { ...p, layers, activeLayerId: l.id };
}

function moveLayer(p: Panel, id: string, dir: 1 | -1): Panel {
  const i = p.layers.findIndex((x) => x.id === id);
  const j = i + dir;
  if (j < 0 || j >= p.layers.length) return p;
  const layers = p.layers.slice();
  [layers[i], layers[j]] = [layers[j], layers[i]];
  return { ...p, layers };
}

function removeLayer(p: Panel, id: string): Panel {
  if (p.layers.length <= 1) return p;
  const layers = p.layers.filter((x) => x.id !== id);
  return { ...p, layers, activeLayerId: p.activeLayerId === id ? layers[layers.length - 1].id : p.activeLayerId };
}
