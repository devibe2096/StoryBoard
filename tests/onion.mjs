// オニオンスキンのヘッドレステスト（ウィンドウを出さない）。
// 1枚目の上側・3枚目の下側に線を引き、何も描いていない2枚目で前後が色付きで透けるかを画素で確かめる。
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve("dist");
const out = resolve("tests/out");
await mkdir(out, { recursive: true });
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

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "OK  " : "NG  "} ${name}${detail ? "  — " + detail : ""}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForSelector('[data-testid="stage"]');

const box = await page.locator('[data-testid="stage"]').boundingBox();
const at = (fx, fy) => [box.x + box.width * (0.2 + fx * 0.6), box.y + box.height * (0.2 + fy * 0.6)];
async function hline(fy) {
  const [x0, y] = at(0.1, fy);
  const [x1] = at(0.9, fy);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move(x1, y, { steps: 10 });
  await page.mouse.up();
}
// ステージ上の1点の色
const pixel = (fx, fy) => {
  const [x, y] = at(fx, fy);
  return page.evaluate(([x, y]) => {
    const c = document.querySelector('[data-testid="stage"]');
    const r = c.getBoundingClientRect();
    const d = c.getContext("2d").getImageData(Math.round(x - r.left), Math.round(y - r.top), 1, 1).data;
    return [d[0], d[1], d[2]];
  }, [x, y]);
};
const isWhite = ([r, g, b]) => r > 245 && g > 245 && b > 245;
const reddish = ([r, g, b]) => r > g + 15 && r > b + 15;
const greenish = ([r, g, b]) => g > r + 15 && g > b;

// 1枚目：上 / 2枚目：何もなし / 3枚目：下 / 4枚目：真ん中
await page.click('[data-testid="add-panel"]').then(() => page.locator('[data-testid="panel-item"]').nth(0).click());
await hline(0.15);
await page.locator('[data-testid="panel-item"]').nth(1).click();
await page.click('[data-testid="add-panel"]');
await hline(0.85);
await page.click('[data-testid="add-panel"]');
await hline(0.5);
await page.locator('[data-testid="panel-item"]').nth(1).click();
await page.mouse.move(5, 5); // ペン先の円が乗らないように

check("オフのときは何も重ならない", isWhite(await pixel(0.5, 0.15)) && isWhite(await pixel(0.5, 0.85)));

await page.click('[data-testid="onion-toggle"]');
const up = await pixel(0.5, 0.15);
const down = await pixel(0.5, 0.85);
check("オンにすると前のパネルが赤っぽく透ける", reddish(up), `rgb=${up}`);
check("オンにすると後のパネルが緑っぽく透ける", greenish(down), `rgb=${down}`);
check("後ろ2枚目（初期設定は1枚）は出ない", isWhite(await pixel(0.5, 0.5)));
await page.screenshot({ path: join(out, "onion-on.png") });

await page.selectOption('[data-testid="onion-after"]', "2");
const mid = await pixel(0.5, 0.5);
check("「後」を2にすると2枚先も出る", greenish(mid), `rgb=${mid}`);
check("離れたパネルほど薄い", mid[0] > down[0], `2枚先 r=${mid[0]} / 1枚先 r=${down[0]}`);

await page.selectOption('[data-testid="onion-before"]', "0");
check("「前」を0にすると前は出ない", isWhite(await pixel(0.5, 0.15)));

// 透けた絵は描いたことにならない（2枚目は空のまま）
const drawn = await page.evaluate(() => window.__sb.flatten(window.__sb.store.project)[1].panel.layers.filter((l) => l.src).length);
check("重ねた絵は今のパネルに混ざらない", drawn === 0);

// 書き出し・再生には出ない：カメラ込み表示で2枚目は白
await page.click('[data-testid="preview"]');
await page.mouse.move(5, 5);
const pv = await page.evaluate(() => {
  const c = document.querySelector('[data-testid="stage"]');
  const d = c.getContext("2d").getImageData(c.width / 2, Math.round(c.height * 0.85), 1, 1).data;
  return [d[0], d[1], d[2]];
});
check("カメラ込み表示（再生と同じ見た目）には出ない", isWhite(pv), `rgb=${pv}`);
await page.click('[data-testid="preview"]');

// 設定は次に開いたときも残る
await page.reload();
await page.waitForSelector('[data-testid="stage"]');
const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("storyboard.onion")));
check("設定が次回も残る", kept.enabled === true && kept.after === 2 && kept.before === 0, JSON.stringify(kept));

check("画面のエラーが出ていない", errors.length === 0, errors.join(" / "));
await browser.close();
server.close();
const ng = results.filter((r) => !r).length;
console.log(`\n${results.length - ng} / ${results.length} 合格`);
process.exit(ng ? 1 : 0);
