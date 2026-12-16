// ホットキーのヘッドレステスト（ウィンドウを出さない）。
// 初期キーで動く／設定画面で変えられる／重なりを警告する／再読み込みしても残る、を確かめる。
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve("dist");
await mkdir(resolve("tests/out"), { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(async (req, res) => {
  let p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!extname(p)) p = join(root, "index.html");
  try {
    const body = await readFile(p);
    res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(0);

let ng = 0;
const check = (name, ok, detail = "") => {
  if (!ok) ng++;
  console.log(`${ok ? "OK  " : "NG  "} ${name}${detail ? "  — " + detail : ""}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const url = `http://127.0.0.1:${server.address().port}/`;
await page.goto(url);
await page.waitForSelector('[data-testid="stage"]');

const sel = () =>
  page.evaluate(() => {
    const { store, flatten } = window.__sb;
    const flat = flatten(store.project);
    return { panels: flat.length, cuts: store.project.scenes.reduce((a, s) => a + s.cuts.length, 0), scenes: store.project.scenes.length };
  });
const current = () => page.locator(".panel-item.selected").first().innerText();
const selectedIndex = () =>
  page.evaluate(() => {
    const items = [...document.querySelectorAll(".panel-item")];
    return items.findIndex((e) => e.classList.contains("selected"));
  });

// 準備：シーン1にカット3つ（パネル追加あり）、シーン2
await page.locator('[data-testid="add-cut"]').click();
await page.locator('[data-testid="add-cut"]').click();
await page.locator('[data-testid="add-scene"]').click();
let s = await sel();
check("準備：3カット＋シーンを足した", s.cuts === 4 && s.scenes === 2, JSON.stringify(s));

// 初期キー
await page.locator("body").click({ position: { x: 5, y: 500 } });
await page.keyboard.press("Home");
check("Home で最初のパネル", (await selectedIndex()) === 0);
await page.keyboard.press("ArrowDown");
check("↓ で次のカットへ", (await selectedIndex()) === 1);
await page.keyboard.press("ArrowDown");
await page.keyboard.press("ArrowUp");
check("↑ で前のカットへ", (await selectedIndex()) === 1);
await page.keyboard.press("End");
check("End で最後のパネル", (await selectedIndex()) === s.panels - 1);
await page.keyboard.press("PageUp");
check("PageUp で前のシーンへ", (await selectedIndex()) === 0 || (await selectedIndex()) < s.panels - 1);
await page.keyboard.press("Control+N");
s = await sel();
check("Ctrl+N でカットが増える", s.cuts === 5, JSON.stringify(s));
await page.keyboard.press("n");
check("N でパネルが増える", (await sel()).panels === s.panels + 1);
await page.keyboard.press("c");
check("C でカメラツール", await page.locator('[data-testid="tool-camera"].on').count() === 1);
await page.keyboard.press("b");
check("B でペンツール", await page.locator('[data-testid="tool-pen"].on').count() === 1);

// 設定画面
await page.keyboard.press("Control+,");
check("Ctrl+, で設定画面が開く", await page.locator('[data-testid="hotkey-dialog"]').count() === 1);
await page.screenshot({ path: "tests/out/hotkeys-dialog.png" });
const before = (await sel()).panels;
await page.keyboard.press("n");
check("設定画面のあいだは操作キーが効かない", (await sel()).panels === before);

// 「ペン」を F2 に変える
await page.locator('[data-testid="hk-set-toolPen"]').click();
await page.keyboard.press("F2");
check("変更で新しいキーが表示される", (await page.locator('[data-testid="hk-key-toolPen"]').innerText()) === "F2");
check("重なりがなければ警告は出ない", await page.locator('[data-testid="hk-warning"]').count() === 0);

// 「消しゴム」を F2 にして重ねる → 警告
await page.locator('[data-testid="hk-set-toolEraser"]').click();
await page.keyboard.press("F2");
check("重なると警告が出る", await page.locator('[data-testid="hk-warning"]').count() === 1);
await page.screenshot({ path: "tests/out/hotkeys-conflict.png" });
// 消しゴムを G に直す → 警告は消える
await page.locator('[data-testid="hk-set-toolEraser"]').click();
await page.keyboard.press("g");
check("直すと警告が消える", await page.locator('[data-testid="hk-warning"]').count() === 0);
// Ctrl+Shift の組み合わせ
await page.locator('[data-testid="hk-set-nextCut"]').click();
await page.keyboard.press("Control+Shift+L");
check("修飾キー付きも割り当てられる", (await page.locator('[data-testid="hk-key-nextCut"]').innerText()) === "Ctrl+Shift+L");
await page.locator('[data-testid="hk-close"]').click();
check("閉じられる", await page.locator('[data-testid="hotkey-dialog"]').count() === 0);

// 新しいキーが効く／古いキーは効かない
await page.keyboard.press("c");
await page.keyboard.press("F2");
check("F2 でペンになる", await page.locator('[data-testid="tool-pen"].on').count() === 1);
await page.keyboard.press("c");
await page.keyboard.press("b");
check("古いキー B は効かない", await page.locator('[data-testid="tool-camera"].on').count() === 1);
await page.keyboard.press("g");
check("G で消しゴム", await page.locator('[data-testid="tool-eraser"].on').count() === 1);
check("ボタンの表示も新しいキーになる", (await page.locator('[data-testid="tool-pen"]').innerText()).includes("F2"));
await page.keyboard.press("Home");
await page.keyboard.press("Control+Shift+L");
check("Ctrl+Shift+L で次のカットへ", (await selectedIndex()) >= 1);

// 保存される
await page.reload();
await page.waitForSelector('[data-testid="stage"]');
await page.locator("body").click({ position: { x: 5, y: 500 } });
await page.keyboard.press("F2");
check("再読み込みしても割り当てが残る", await page.locator('[data-testid="tool-pen"].on').count() === 1);

// 初期設定に戻す
await page.keyboard.press("Control+,");
await page.locator('[data-testid="hk-reset-all"]').click();
check("すべて初期設定に戻せる", (await page.locator('[data-testid="hk-key-toolPen"]').innerText()) === "B");
await page.keyboard.press("Escape");
check("Esc で閉じる", await page.locator('[data-testid="hotkey-dialog"]').count() === 0);

// 文字入力中は効かない
await page.locator('[data-testid="title"]').click();
const p0 = (await sel()).panels;
await page.keyboard.type("nbc");
check("タイトル入力中は操作キーが効かない", (await sel()).panels === p0 && (await page.locator('[data-testid="title"]').inputValue()).endsWith("nbc"));

check("画面のエラーが出ていない", errors.length === 0, errors.join(" | "));
await browser.close();
server.close();
process.exit(ng ? 1 : 0);
