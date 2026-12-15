// アプリアイコンの元画像（1024px）を作る。3コマが並ぶ紙の絵。
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<body style="margin:0;background:transparent"><canvas id=c width=1024 height=1024></canvas><script>
  const c=document.getElementById('c').getContext('2d');
  c.fillStyle='#1f2a44';c.beginPath();c.roundRect(40,40,944,944,200);c.fill();
  c.fillStyle='#f4efe4';c.beginPath();c.roundRect(200,130,624,764,40);c.fill();
  const ys=[200,430,660];
  ys.forEach((y,i)=>{c.strokeStyle='#1f2a44';c.lineWidth=22;c.strokeRect(260,y,300,180);
   c.fillStyle=['#e8664a','#f2b134','#4aa3a2'][i];c.fillRect(600,y+30,170,26);c.fillRect(600,y+90,120,26);});
  c.strokeStyle='#e8664a';c.lineWidth=18;c.beginPath();c.moveTo(300,340);c.quadraticCurveTo(400,230,520,300);c.stroke();
  </script></body>`);
  await p.locator('#c').screenshot({ path: process.argv[2], omitBackground: true });
  await b.close();
})();
