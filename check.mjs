// Run: node check.mjs <output folder>. Plays the real page in hidden, muted Chrome (needs Node 22+ and Chrome).
import { spawn } from 'node:child_process'; import { createServer } from 'node:http'; import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert';
const out = process.argv[2] || tmpdir(), port = 20000 + Math.floor(Math.random() * 20000);
const ch = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'ufo-')), 'about:blank'], { stdio: 'ignore' });
const types = { html: 'text/html', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
const web = createServer((q, a) => { const f = q.url === '/' ? 'index.html' : q.url.slice(1); try { const b = readFileSync(new URL(f, import.meta.url)); a.setHeader('content-type', types[f.split('.').pop()] ?? 'text/plain'); a.end(b); } catch { a.statusCode = 404; a.end(); } });
await new Promise(r => web.listen(0, '127.0.0.1', r)); const site = `http://127.0.0.1:${web.address().port}/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {} }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const wait = {}, errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) wait[d.id](d.result ?? d); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description); };
  const cdp = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const js = async e => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description); return r.result.value; };
  const shot = async n => writeFileSync(join(out, n + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const touch = (type, pts) => cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await size(844, 390); await cdp('Page.navigate', { url: site }); await sleep(1800); await shot('home');
  await js(`document.documentElement.requestFullscreen = undefined; $('go').click()`);
  // two thumbs at once: blue up, red down
  await touch('touchStart', [[40, 120], [800, 280]]);
  let moved = false; for (let i = 0; i < 30 && !moved; i++) { await sleep(100); moved = await js('ufo[0].y < 45 && ufo[1].y > 55'); }
  assert(moved, 'both players move at the same time');
  await touch('touchEnd', []); assert.equal(await js('input.join()'), '0,0');
  // autopilot keeps the rally going so the speed-up can be measured
  await js(`window.bot = setInterval(() => { for (const s of [0,1]) ufo[s].y = clamp(ball.y + (s ? 6 : -6), 18, 82); }, 4)`);
  await sleep(4200); await shot('play'); await js('clearInterval(bot)');
  const sim = await js(`(() => { newGame(); mode = 'play'; let walls = 0, lo = 1e9, hi = 0, max = 0; const w = sfx.wall; sfx.wall = () => walls++;
    for (let i = 0; i < 240 * 120; i++) { for (const s of [0,1]) ufo[s].y = clamp(ball.y + 11 * Math.sin(i / 97 + s), 18, 82); step(1/240); if (ball.live) { lo = Math.min(lo, ball.y); hi = Math.max(hi, ball.y); max = Math.max(max, ball.speed); } }
    sfx.wall = w; return { walls, lo, hi, max, score: score.join() }; })()`);
  console.log(sim); assert(sim.walls > 5 && sim.lo >= 7.3 && sim.hi <= 92.7 && sim.max === 145, 'walls hold and speed is capped');
  // fair straight shot: centre hit goes straight; missed ball scores for the other side
  assert(await js(`(() => { newGame(); ball.live = true; ball.vx = 1; ball.vy = 0; for (let i = 0; i < 2400 && ball.vx > 0; i++) step(1/240); return Math.abs(ball.vy) < 1e-9 && ball.vx < 0 && ball.speed > START_SPEED; })()`), 'straight hit');
  // trick shot: only the exact tip shrinks the ball, sends it straight to the net, and a block restores it
  const tip = (off, block) => js(`(() => { newGame(); mode = 'play'; ball.live = true; ball.vx = -1; ball.vy = 0; ufo[0].y = 50 - ${off} * HALF; ufo[1].y = 30; let walls = 0, small = 0; const w = sfx.wall; sfx.wall = () => walls++;
    for (let i = 0; i < 480 && ball.vx < 0; i++) step(1/240); const size = ball.size / R;
    for (let i = 0; i < 960 && ball.live && ball.vx > 0; i++) { if (${block}) ufo[1].y = clamp(ball.y, 18, 82); step(1/240); small = Math.max(small, ball.r === R ? 0 : 1 - ball.r / R); }
    sfx.wall = w; return [size, walls, small > .49, ball.size / R, score.join()].join(' '); })()`);
  for (const o of [1.05, -1.05]) { assert.equal(await tip(o, false), '0.5 0 true 1 1,0', 'tip shot scores if nobody blocks'); assert.equal(await tip(o, true), '0.5 0 true 1 0,0', 'tip shot can be blocked'); }
  for (const o of [.95, -.95]) assert((await tip(o, true)).startsWith('1 '), 'just inside the tip is a normal hit');
  await js(`newGame(); mode = 'play'; ball.live = true; ball.vx = -1; ball.vy = 0; ball.x = 45; ufo[0].y = 36.4`); await sleep(420); await shot('edge');
  await js(`mode = 'play'; newGame(); score[0] = 6; ball.live = true; ball.vx = 1; ball.vy = 0; ufo[1].y = 20; for (let i = 0; i < 2400 && mode === 'play'; i++) step(1/240);`);
  assert.equal(await js(`mode + score.join() + $('msg').textContent + $('go').textContent`), 'over7,0Blue winsPlay again'); await sleep(700); await shot('win');
  await js(`$('go').click()`); assert.equal(await js('mode + score.join()'), 'play0,0');
  // phone locked upright: game is turned, blue sits at the top of the screen
  await size(390, 844); await sleep(400); await touch('touchStart', [[280, 40]]); await sleep(300);
  assert.equal(await js('rotated + " " + input.join()'), 'true -1,0'); await shot('locked'); await touch('touchEnd', []);
  const app = await cdp('Page.getAppManifest'); assert.deepEqual(app.errors, []); assert(app.data.includes('landscape'));
  assert.deepEqual((await cdp('Page.getInstallabilityErrors')).installabilityErrors, [], 'phone can install it');
  web.close(); web.closeAllConnections(); await cdp('Page.navigate', { url: site }); await sleep(1500);
  assert.equal(await js(`document.title + ' ' + mode`), 'UFO duel home', 'opens with no connection');
  // buttons touch both sides of the screen, with and without a notch
  for (const n of [0, 59]) {
    await cdp('Emulation.setSafeAreaInsetsOverride', { insets: { left: n, right: n } }); await size(844, 390); await js('resize()');
    await js(`$('stage').classList.contains('home') && $('go').click()`); await sleep(400);
    const b = await js(`[...document.querySelectorAll('.pad')].map(p => p.getBoundingClientRect()).map(r => [r.left, r.right])`);
    assert(b[0][0] === 0 && b[1][0] === 0 && b[2][1] === 844 && b[3][1] === 844, 'buttons reach the sides ' + b);
    assert(await js(`edge * innerHeight / 100 >= ${n} + 40`), 'arrows and UFOs clear the notch');
    await touch('touchStart', [[1, 60], [843, 330]]); await sleep(150); assert.equal(await js('input.join()'), '-1,1', 'very edge responds'); await shot('sides' + n); await touch('touchEnd', []);
  }
  assert.deepEqual(errors, []); console.log('all checks passed');
  ws.close();
} finally { ch.kill(); web.close(); web.closeAllConnections(); }
