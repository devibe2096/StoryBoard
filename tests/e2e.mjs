// 画面を出さずに（ヘッドレスの Edge で）一通り操作して確かめるテスト。
// 使い方: npm run build && npm run test:e2e   結果の画像・書き出しは tests/out に出る。
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve("dist");
const out = resolve("tests/out");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const server = createServer(async (req, res) => {
  let p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!extname(p)) p = join(root, "index.html");
  try {
    const body = await readFile(p);
    res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(await readFile(join(root, "index.html")));
  }
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "NG  "} ${name}${detail ? "  — " + detail : ""}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto(url);
await page.waitForSelector('[data-testid="stage"]');

const state = () => page.evaluate(() => {
  const { store, flatten } = window.__sb;
  const p = store.project;
  const flat = flatten(p);
  return {
    scenes: p.scenes.length,
    cuts: p.scenes.reduce((a, s) => a + s.cuts.length, 0),
    panels: flat.length,
    durations: flat.map((f) => f.panel.duration),
    drawn: flat.map((f) => f.panel.layers.filter((l) => l.src).length),
    layers: flat.map((f) => f.panel.layers.length),
    dialogue: flat.map((f) => f.panel.dialogue),
    action: flat.map((f) => f.panel.action),
    cam: flat.map((f) => f.panel.camera),
  };
});

async function stageBox() {
  return page.locator('[data-testid="stage"]').boundingBox();
}
// ステージ座標の割合で線を引く
async function stroke(points) {
  const b = await stageBox();
  // ステージ（16:9）は余白付きで中央にある。ここでは見た目の中央付近だけ使う
  const map = ([fx, fy]) => [b.x + b.width * (0.2 + fx * 0.6), b.y + b.height * (0.2 + fy * 0.6)];
  const [x0, y0] = map(points[0]);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (const p of points.slice(1)) {
    const [x, y] = map(p);
    await page.mouse.move(x, y, { steps: 6 });
  }
  await page.mouse.up();
}
const click = (id) => page.click(`[data-testid="${id}"]`);

// 1. 描画
await stroke([[0.1, 0.5], [0.3, 0.2], [0.5, 0.6], [0.8, 0.3]]);
let s = await state();
check("ペンで描くと線画レイヤーに絵が入る", s.drawn[0] === 1);

// 2. セリフ・ト書き・秒数
await page.fill('[data-testid="dialogue"]', "A「ここはどこ？」");
await page.fill('[data-testid="action"]', "Aがあたりを見回す。");
await page.fill('[data-testid="duration"]', "3");
await page.locator('[data-testid="title"]').fill("テスト絵コンテ");
s = await state();
check("セリフ・ト書き・秒数が入る", s.dialogue[0] === "A「ここはどこ？」" && s.action[0] === "Aがあたりを見回す。" && s.durations[0] === 3, JSON.stringify(s.durations));

// 3. コマ割り
await click("add-panel");
await stroke([[0.2, 0.2], [0.8, 0.8]]);
await click("add-cut");
await stroke([[0.5, 0.1], [0.5, 0.9]]);
await page.fill('[data-testid="dialogue"]', "B「こっちだ」");
await click("add-scene");
await stroke([[0.1, 0.9], [0.9, 0.1]]);
await click("add-panel");
await stroke([[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7], [0.3, 0.3]]);
s = await state();
check("シーン・カット・パネルを足せる", s.scenes === 2 && s.cuts === 3 && s.panels === 5, `scenes=${s.scenes} cuts=${s.cuts} panels=${s.panels}`);
check("足したパネルにもそれぞれ描ける", s.drawn.every((d) => d >= 1), JSON.stringify(s.drawn));

// 4. 元に戻す
await click("undo");
s = await state();
check("元に戻すで最後の線が消える", s.drawn[4] === 0);
await page.keyboard.press("Control+y");
s = await state();
check("やり直すで戻る", s.drawn[4] === 1);

// 5. 消しゴム
await click("tool-eraser");
await stroke([[0.3, 0.3], [0.7, 0.7]]);
await click("tool-pen");

// 6. 画像の取り込み（ファイル選択）
const png = Buffer.from(
  await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 300;
    const g = c.getContext("2d");
    g.fillStyle = "#88c";
    g.fillRect(0, 0, 400, 300);
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(200, 150, 80, 0, Math.PI * 2);
    g.fill();
    return Array.from(new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer()));
  }),
);
await writeFile(join(out, "import.png"), png);
const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("import-image")]);
await chooser.setFiles(join(out, "import.png"));
await page.waitForFunction(() => window.__sb.flatten(window.__sb.store.project)[4].panel.layers.length === 3);
s = await state();
check("手描き画像を新しいレイヤーとして取り込める", s.layers[4] === 3);

// 7. カメラ：1枚目にプリセット、3枚目はドラッグで
await page.locator('[data-testid="panel-item"]').nth(0).click();
await page.click("text=寄り（T.U.）");
await page.locator('[data-testid="panel-item"]').nth(2).click();
await click("tool-camera");
await page.click("text=終了の枠");
{
  const b = await stageBox();
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  // 角をつかんで縮める（＝ズーム）→ 中を持って右へ動かす
  const st = await state();
  void st;
  const corner = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="stage"]').getBoundingClientRect();
    const m = 0.16;
    const s = Math.min((c.width * (1 - 2 * m)) / 1280, (c.height * (1 - 2 * m)) / 720);
    return { x: c.left + (c.width + 1280 * s) / 2, y: c.top + (c.height + 720 * s) / 2, s };
  });
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x - 200 * corner.s * 1.6, corner.y - 112 * corner.s * 1.6, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy - 30, { steps: 8 });
  await page.mouse.up();
}
s = await state();
check("1枚目にカメラ（寄り）が入る", s.cam[0].enabled && s.cam[0].end.zoom > 1.5, `end.zoom=${s.cam[0].end.zoom}`);
check("ドラッグでカメラ枠をズーム・移動できる", s.cam[2].enabled && s.cam[2].end.zoom > 1.2 && s.cam[2].end.x > 700, `zoom=${s.cam[2].end.zoom.toFixed(2)} x=${s.cam[2].end.x.toFixed(0)}`);
await page.screenshot({ path: join(out, "01-camera.png") });
await click("tool-pen");

// 8. タイムライン：尺をドラッグで変える
{
  const before = (await state()).durations[1];
  const h = await page.locator('[data-testid="trim"]').nth(1).boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 80, h.y + h.height / 2, { steps: 6 });
  await page.mouse.up();
  const after = (await state()).durations[1];
  check("タイムラインの右端ドラッグで尺が伸びる", Math.abs(after - before - 1) < 0.05, `${before}→${after}`);
}
// 並べ替え（最後のブロックを先頭へ）
{
  const ids = () => page.evaluate(() => window.__sb.flatten(window.__sb.store.project).map((f) => f.panel.id));
  const b0 = await ids();
  const blocks = page.locator('[data-testid="tl-block"]');
  const from = await blocks.nth(4).boundingBox();
  const to = await blocks.nth(3).boundingBox();
  await page.mouse.move(from.x + 20, from.y + 30);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + 30, { steps: 8 });
  await page.mouse.up();
  const b1 = await ids();
  check("タイムラインのドラッグで並べ替えできる", b1[3] === b0[4] && b1[4] === b0[3]);
}

// 9. 再生
await page.locator('[data-testid="panel-item"]').nth(0).click();
await click("play");
await page.waitForTimeout(1200);
const t1 = await page.textContent('[data-testid="time"]');
await page.screenshot({ path: join(out, "02-playing.png") });
await click("play");
check("再生すると時刻が進む", !t1.startsWith("0+00 "), t1);

// 9b. ディゾルブと音声
await page.locator('[data-testid="panel-item"]').nth(1).click();
await page.selectOption('.inspector select >> nth=0', "fade");
{
  // 1秒・440Hz の WAV を作って読み込む
  const sr = 8000, n = sr * 2;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin((i / sr) * 2 * Math.PI * 440) * 8000), 44 + i * 2);
  await writeFile(join(out, "tone.wav"), wav);
  const [ch] = await Promise.all([page.waitForEvent("filechooser"), page.click("text=音声を読み込む")]);
  await ch.setFiles(join(out, "tone.wav"));
  await page.waitForSelector(".audio-bar");
  check("音声を読み込むとタイムラインに出る", true);
}

// 10. 書き出し：PDF
async function download(id) {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), click(id)]);
  const p = join(out, d.suggestedFilename());
  await d.saveAs(p);
  return p;
}
{
  const p = await download("export-pdf");
  const buf = await readFile(p);
  check("PDF を書き出せる", buf.subarray(0, 5).toString() === "%PDF-" && buf.length > 20_000, `${(buf.length / 1024).toFixed(0)}KB`);
}
// 画像
{
  const [d] = await Promise.all([page.waitForEvent("download"), click("export-png")]);
  const p = join(out, d.suggestedFilename());
  await d.saveAs(p);
  const buf = await readFile(p);
  check("絵コンテシートを PNG で書き出せる", buf.subarray(1, 4).toString() === "PNG", d.suggestedFilename());
}
// 動画
{
  const p = await download("export-video");
  const buf = await readFile(p);
  const isMp4 = buf.subarray(4, 8).toString() === "ftyp";
  const total = (await state()).durations.reduce((a, b) => a + b, 0);
  // 書き出した動画をページで読み込み、長さを確かめる
  const info = await page.evaluate(async (bytes) => {
    const v = document.createElement("video");
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "video/mp4" }));
    await new Promise((r, j) => ((v.onloadedmetadata = r), (v.onerror = () => j(new Error("読めない")))));
    // 1枚目（寄りのカメラ）の終わり近くのコマを画像にする
    v.currentTime = 2.9;
    await new Promise((r) => (v.onseeked = r));
    const c = document.createElement("canvas");
    c.width = 640; c.height = 360;
    c.getContext("2d").drawImage(v, 0, 0, 640, 360);
    return { duration: v.duration, frame: c.toDataURL("image/png") };
  }, Array.from(buf)).catch((e) => ({ duration: String(e), frame: "" }));
  const dur = info.duration;
  if (info.frame) await writeFile(join(out, "video-frame.png"), Buffer.from(info.frame.split(",")[1], "base64"));
  const hasAudio = buf.includes(Buffer.from("soun"));
  check("動画に音声トラックが入る", hasAudio);
  check("アニマティクス動画（MP4）を書き出せる", isMp4 && typeof dur === "number" && Math.abs(dur - total) < 0.2, `${(buf.length / 1024).toFixed(0)}KB 長さ=${dur} 期待=${total}`);
}

// 11. 保存 → 開き直し
{
  const p = await download("save");
  const json = JSON.parse(await readFile(p, "utf8"));
  check("プロジェクトを保存できる", json.format === "storyboard-project" && json.scenes.length === 2);
  const before = await state();
  await page.reload();
  await page.waitForSelector('[data-testid="stage"]');
  page.once("dialog", (d) => d.accept());
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("text=開く")]);
  await chooser.setFiles(p);
  await page.waitForFunction(() => window.__sb.flatten(window.__sb.store.project).length === 5);
  const after = await state();
  check("保存したファイルを開き直すと同じ中身", JSON.stringify(after) === JSON.stringify(before));
}
await page.screenshot({ path: join(out, "03-reopened.png") });

check("画面のエラーが出ていない", errors.length === 0, errors.join(" / "));

await browser.close();
server.close();
const ng = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - ng} / ${results.length} 合格`);
process.exit(ng ? 1 : 0);
