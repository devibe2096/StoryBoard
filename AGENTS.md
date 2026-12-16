# コマ帳 StoryBoard

絵コンテ（ストーリーボード）を作る自分用デスクトップアプリ。Toon Boom Storyboard Pro の機能の考え方だけ参考にし、名前・見た目・文言はオリジナル。

## 技術
- Tauri 2（裏は Rust、画面は TypeScript + Vite + React）。
- 保存は JSON 1ファイル（`.sbd`）。絵はレイヤーごとに PNG の dataURL で中に入れる。
- 書き出しは画面側で作る：シート PDF（jsPDF にシート画像を貼る。日本語フォントを埋め込まないため）、シート PNG、動画 MP4（WebCodecs + mp4-muxer、H.264 が無ければ VP9/AV1。WebCodecs が無ければ WebM 実時間録画）。
- Rust 側はファイル書き込み（`write_file`、生バイト＋`x-path` ヘッダー）、読み込み、自動保存（アプリのデータフォルダーの `autosave.sbd`）だけ。

## 構成
- `src/model.ts` データの形と、形を変える関数・カメラ補間
- `src/store.ts` 状態と元に戻す（`update(fn, mergeKey)` 同じキーは1回にまとめる）
- `src/render.ts` レイヤーのキャンバス化・カメラ込みの描画
- `src/exporters.ts` シート・PDF・動画
- `src/hotkeys.ts` ホットキーの定義・保存（localStorage `storyboard.hotkeys`）/ `HotkeySettings.tsx` 設定画面
- `src/Editor.tsx` 描画とカメラ枠 / `Outline.tsx` 左の一覧 / `Inspector.tsx` 右 / `Timeline.tsx` 下

## 決まりごと
- UI にアイコン（絵文字・汎用アイコン）は使わない。文字だけ。
- 確認はヘッドレスで（ウィンドウを開かない）：`npm run build` → `npm run test:e2e`（インストール済みの Edge をヘッドレスで使う。結果は `tests/out`）。Rust は `cargo test`（src-tauri）。
- 起動: `npm run tauri dev` / 本番ビルド: `npx tauri build --no-bundle` → `src-tauri/target/release/storyboard.exe`。
- アプリを開くショートカットはこのフォルダーの中（`コマ帳 StoryBoard.lnk`）に置く。デスクトップにも同じものがある（初回にピン止めしやすくするため。消さない）。作り直したら、両方が新しい exe を指していることを確かめる。
