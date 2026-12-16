import { useEffect, useState } from "react";
import { ACTIONS, comboLabel, eventToCombo, findConflicts, resetAllBindings, resetBinding, setBinding, useBindings, type ActionId } from "./hotkeys";

/** ホットキーの設定画面。「変更」を押してから、割り当てたいキーを押す。 */
export function HotkeySettings({ onClose }: { onClose: () => void }) {
  const bindings = useBindings();
  const [listening, setListening] = useState<ActionId | null>(null);
  const conflicts = findConflicts(bindings);
  const label = (id: ActionId) => ACTIONS.find((a) => a.id === id)!.label;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (listening) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return setListening(null);
        const c = eventToCombo(e);
        if (!c) return; // 修飾キーだけのときは続けて待つ
        setBinding(listening, c);
        setListening(null);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [listening, onClose]);

  const groups = [...new Set(ACTIONS.map((a) => a.group))];
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="hotkey-dialog">
      <div className="dialog">
        <div className="dialog-head">
          <h2>ホットキー設定</h2>
          <span className="muted">「変更」を押してから、割り当てたいキーを押します（Esc でやめる）</span>
          <span className="spacer" />
          <button onClick={resetAllBindings} data-testid="hk-reset-all">すべて初期設定に戻す</button>
          <button onClick={onClose} data-testid="hk-close">閉じる</button>
        </div>
        {conflicts.size > 0 && (
          <div className="warn" data-testid="hk-warning">
            キーが重なっています。重なっている場合は、一覧の上にある操作が先に動きます。
            <ul>
              {[...conflicts].map(([c, ids]) => (
                <li key={c}>
                  <b>{comboLabel(c)}</b>：{ids.map(label).join(" と ")}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="dialog-body">
          {groups.map((g) => (
            <section key={g}>
              <h3>{g}</h3>
              {ACTIONS.filter((a) => a.group === g).map((a) => {
                const c = bindings[a.id];
                const dup = !!c && conflicts.has(c);
                const edit = listening === a.id;
                return (
                  <div className={"hk-row" + (dup ? " dup" : "")} key={a.id} data-testid={`hk-${a.id}`}>
                    <span className="hk-name">{a.label}</span>
                    <span className={"hk-key" + (edit ? " listening" : "")} data-testid={`hk-key-${a.id}`}>
                      {edit ? "キーを押してください…" : comboLabel(c)}
                    </span>
                    {dup && <span className="hk-dup">重なり</span>}
                    <button onClick={() => setListening(edit ? null : a.id)} data-testid={`hk-set-${a.id}`}>変更</button>
                    <button onClick={() => (setBinding(a.id, ""), setListening(null))} disabled={!c}>解除</button>
                    <button onClick={() => resetBinding(a.id)} disabled={c === a.def}>初期値</button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
