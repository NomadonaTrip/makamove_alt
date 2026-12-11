(function(){
const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = t => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- LED dot-matrix type (the bpco "SAY HI", as a scoreboard) ----------
   Text is rasterised offscreen, sampled on a grid, and each lit cell becomes a
   dot. The dark panel grid is a CSS background at the same pitch, so only lit
   dots are drawn per frame. The sign powers on dot by dot, then a hot band
   chases across it. */
const COL = ['#A3194A', '#FF2D6F', '#FF86AE', '#FFE6EE'];
function LED(canvas){
  const ctx = canvas.getContext('2d');
  let dots = [], W = 0, H = 0, r = 0, t0 = 0, visible = false, raf = 0;
  function build(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.getBoundingClientRect().width;
    if (!cssW) return;
    const lines = (cssW < 600 && canvas.dataset.linesSm ? canvas.dataset.linesSm : canvas.dataset.lines).split('|');
    const step = cssW < 520 ? 4 : cssW < 900 ? 5 : 6;
    const off = document.createElement('canvas'), o = off.getContext('2d');
    o.font = '900 100px "Big Shoulders Display"';
    const widest = Math.max(...lines.map(l => o.measureText(l).width));
    const fs = Math.floor(100 * cssW * .98 / widest), lh = fs * .9;
    const cssH = Math.ceil(lh * (lines.length - 1) + fs * .86);
    off.width = Math.ceil(cssW); off.height = cssH;
    o.font = '900 ' + fs + 'px "Big Shoulders Display"';
    o.textAlign = 'center'; o.fillStyle = '#fff';
    lines.forEach((l, i) => o.fillText(l, cssW / 2, fs * .8 + i * lh));
    const data = o.getImageData(0, 0, off.width, off.height).data;
    dots = [];
    for (let y = step / 2; y < cssH; y += step)
      for (let x = step / 2; x < cssW; x += step)
        if (data[(Math.floor(y) * off.width + Math.floor(x)) * 4 + 3] > 110) dots.push([x, y, Math.random()]);
    W = cssW; H = cssH; r = step * .36;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.height = cssH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    canvas.style.background = 'radial-gradient(circle, rgba(110,155,255,.13) ' + (r * .8) + 'px, transparent ' + (r * .8 + .6) + 'px) 0 0/' + step + 'px ' + step + 'px';
    draw(performance.now());
  }
  function draw(t){
    ctx.clearRect(0, 0, W, H);
    const on = !t0 ? 0 : clamp((t - t0) / 1100);
    const sweep = (((t - t0) * .00032) % 1.7 - .35) * W;
    const b = [[], [], [], []];
    for (const d of dots){
      if (d[2] > on) continue;
      let k = 1;
      k = .62 + .16 * Math.sin(t * .004 + d[2] * 40) + Math.max(0, 1 - Math.abs(d[0] - sweep) / (W * .07)) * .7;
      if (on < 1 && d[2] > on - .08) k = 1.3;          // the power-on flash
      b[k > 1.12 ? 3 : k > .86 ? 2 : k > .5 ? 1 : 0].push(d);
    }
    b.forEach((list, i) => {
      ctx.fillStyle = COL[i]; ctx.beginPath();
      for (const d of list){ ctx.moveTo(d[0] + r, d[1]); ctx.arc(d[0], d[1], r, 0, 6.2832); }
      ctx.fill();
    });
  }
  function loop(t){ draw(t); if (visible) raf = requestAnimationFrame(loop); }
  new IntersectionObserver(es => {
    visible = es[0].isIntersecting;
    if (visible){ if (!t0) t0 = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); }
  }).observe(canvas);
  return { build };
}
const leds = [...document.querySelectorAll('canvas.led')].map(LED);

/* ---------- 2 · the type walls (the pitch): words light up like a teleprompter ----------
   each .wall section runs its own copy: its own fit, its own reveal, its own applause sign if it has one */
const narrow = matchMedia('(max-width:900px)');
const gutter = vw => Math.min(40, Math.max(16, vw * .04));
function TypeWall(sec){
  const lines = [...sec.querySelectorAll('.wline')];
  lines.forEach(line => {
    [...line.childNodes].forEach(n => {
      const hot = n.nodeName === 'EM';
      if (n.nodeType !== 3 && !hot) return;
      const frag = document.createDocumentFragment();
      n.textContent.split(/\s+/).filter(Boolean).forEach(tok => {
        const s = document.createElement('span');
        s.className = hot ? 'w hot' : 'w'; s.textContent = tok; frag.append(s);
      });
      line.replaceChild(frag, n);
    });
  });
  const items = [...sec.querySelectorAll('.w, .obj, .wnote')];
  const stick = sec.querySelector('.stick'), sign = sec.querySelector('.applause');
  let lineW = [];
  /* desktop: shrink the wall's type until the longest line fits inside the gutters, with a
     little slack left over so even that line can drift */
  function measure(){
    stick.style.setProperty('--wfit', 1);
    lineW = lines.map(l => l.scrollWidth);
    if (narrow.matches) return;
    const vw = document.documentElement.clientWidth, room = (vw - 2 * gutter(vw)) * .94, widest = Math.max(...lineW);
    const fit = widest > room ? room / widest : 1;
    stick.style.setProperty('--wfit', fit.toFixed(4));
    lineW = lineW.map(w => w * fit);
  }
  function update(p){
    const n = Math.round(seg(p, .04, .78) * items.length);
    items.forEach((el, i) => el.classList.toggle('lit', i < n));
    if (sign) sign.classList.toggle('on', p > .8);
    if (narrow.matches) return;
    /* lines slide in from alternate sides (never past the gutters), come to rest centred
       by 40% of the scene, and hold still there so the rest can be read */
    const cw = document.documentElement.clientWidth, g = gutter(cw), settle = ease(seg(p, 0, .4));
    lines.forEach((l, i) => {
      const w = lineW[i], dir = +l.dataset.dir, c = (cw - w) / 2;
      const m = Math.min(Math.max(0, cw - 2 * g - w) / 2, cw * .07);
      const x = c + dir * m * (1 - settle);
      l.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)';
    });
  }
  return { sec, measure, update };
}
const walls = [...document.querySelectorAll('.wall')].map(TypeWall);
function measure(){ walls.forEach(w => w.measure()); }

/* ---------- 2 · the swipe machine, then the pull-back ----------
   The rhyme's words light up with the scroll, and the swipes finish well before the first line does.
   .02–.34 line one lights; three swipes .03–.25, the late reply .26–.41 · .40–.48 desktop: the last card moves to centre stage
   .50 the card is stamped "Married" while the twist line lights under it (.50–.56); line two never shows before then
   .61–.84 the camera pulls back; the clip was on the studio's big screen. .61–.68 the torn halves fall and the answer's
   words drop away. Headlights in the mist: white bulbs .62–.71 and the words "Make A Move" .645–.735 fade in slowly through the fog
   (while the pieces fall) · .7–.79 the words close up into the logotype · .72–.8 the mist clears · box + backdrop .74–.79 ·
   "Meet the one meant for you." .77–.82 · .78–.84 it all warms to gold and pink · .85+ the house lights go gold
   The question-mark beat: at .61 the timeline above holds for BEAT screens of scroll while b runs 0–1
   (rantProg), so every timing above keeps its scroll position. b .05–.19 a big "?" slams in above Dayo's head ·
   .27–.4 the rhyme and the twist fade · .4–.56 Dayo becomes the crying woman, and the show's spotlight and podium
   ring give way to cold fog and rain (.gloom) · .62–.72 her photo tears in two while .59–.88 the answer lights word
   by word under the card · the beat ends there; the fall belongs to the pull-back below */
const rcards = [...document.querySelectorAll('#swipe .scard:not(.match, .lady)')], RL = rcards.length;
const rlines = [...document.querySelectorAll('#swipe .ln')];
const words = el => { const ws = el.textContent.trim().split(/\s+/); el.textContent = ''; return ws.map(w => { const sp = document.createElement('span'); sp.className = 'rw'; sp.textContent = w; el.append(sp, ' '); return sp; }); };
const rW = [words(rlines[0]), words($('rCap')), [...$('rNext').children].flatMap(words)];
const rH2 = $('h-swipe'), qMark = $('qMark'), lady = $('ladyCard'), rNext = $('rNext');
/* tears a card's two halves apart, k 0–1 */
/* tears a card's two halves apart (k 0–1), then lets each half fall off the screen (fl, fr 0–1) */
const tear = (card, k, fl = 0, fr = 0) => { const spread = innerWidth < 600 ? 9 : 18, drop = innerHeight * 1.25;
  card.querySelector('.l').style.transform = 'translateY(' + (fl * fl * drop).toFixed(1) + 'px) translate(' + (-k * spread - fl * 14).toFixed(1) + '%,' + (k * 6).toFixed(1) + '%) rotate(' + (-k * 9 - fl * 34).toFixed(1) + 'deg)';
  card.querySelector('.r').style.transform = 'translateY(' + (fr * fr * drop).toFixed(1) + 'px) translate(' + (k * spread + fr * 12).toFixed(1) + '%,' + (k * 10).toFixed(1) + '%) rotate(' + (k * 11 + fr * 28).toFixed(1) + 'deg)'; };
/* Q: once the sign is lit (p = 1), the scene holds for Q screens of scroll while q runs 0–1: the first move.
   q .02 floodlights sweep (timed) · .28–.6 the studio dims · .3–.7 the camera pushes in on the screen · .7+ the question is up */
const FZ = .61, BEAT = 1.1, Q = 1.6;
function rantProg(){
  const r = $('swipe').getBoundingClientRect(), span = r.height - innerHeight, bp = BEAT * innerHeight, qh = Q * innerHeight, rest = span - bp - qh;
  if (rest <= 0) return [0, 0, 0];
  const px = clamp(-r.top, 0, span), pre = FZ * rest;
  return px < pre ? [px / rest, 0, 0] : px < pre + bp ? [FZ, (px - pre) / bp, 0]
    : px < bp + rest ? [(px - bp) / rest, 1, 0] : [1, 1, (px - bp - rest) / qh];
}
const light = (ws, f) => { const n = Math.round(f * ws.length); ws.forEach((w, i) => w.classList.toggle('lit', i < n)); };
const rStick = $('rantStick'), rCam = $('rantCam'), rSlot = $('rantSlot'), rStack = document.querySelector('#swipe .sstack'), rText = document.querySelector('#swipe .rtext');
const st = cls => document.querySelectorAll('#studio ' + cls);
const rPods = [...document.querySelectorAll('#studio .pod')];
/* the studio is revealed a layer at a time as the camera pulls back */
const rLayers = [
  [st('.st-haze, .st-led'), .62, .71], [st('.st-floor, .st-refl'), .65, .74],
  [st('.pod'), .68, .77], [st('.st-rig, .st-beam'), .71, .8, true], [[$('stCrowd')], .75, .84]
];
const centreMQ = matchMedia('(min-width:901px) and (min-height:501px)');
const sineIO = t => (1 - Math.cos(Math.PI * t)) / 2;   // easeInOutSine, for the lights
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const rT = rcards.map((c, i) => .03 + i * .08);
const rDir = rcards.map((c, i) => i % 2 ? 1 : -1);
let lastR = 0, lastB = 0, lastQ = 0, cuesArmed = false;
/* sound for the scene: each cue plays once as its beat is crossed scrolling forward, never on the way back up.
   The first pass (page load, or a restored scroll position) only takes a reading, so nothing fires at once */
const BEATS = [
  ...rT.map(t => ['p', t + .03, 'swipe']), ['p', .26, 'ping'], ['p', .5, 'buzz'],
  ['b', .08, 'slam'], ['b', .62, 'rip'], ['p', .612, 'fall'], ['p', .63, 'bulbs'], ['p', .84, 'sign'],
  ['q', .02, 'flood'], ['q', .3, 'push'], ['q', .7, 'ask']
];
function rantCues(p, b, q){
  if (cuesArmed) {
    const now = { p, b, q }, was = { p:lastR, b:lastB, q:lastQ };
    BEATS.forEach(([k, at, n]) => { if (was[k] < at && now[k] >= at) Snd.play(n); });
  }
  cuesArmed = true; lastQ = q;
}
function rant(p, b, q = 0){
  rantCues(p, b, q);
  light(rW[0], seg(p, .02, .34));
  light(rW[1], seg(p, .5, .56));      // the twist lights word by word as the card is stamped
  light(rW[2], seg(b, .59, .88));     // the answer, under the card as she tears
  rNext.style.opacity = seg(b, .56, .59).toFixed(3);
  rW[2].forEach((w, i) => {             // ...then its words drop away one after another
    const f = seg(p, .612 + i * .005, .645 + i * .005), dir = i % 2 ? 1 : -1;   // as the camera starts to pull back
    w.style.transform = f ? 'translateY(' + (f * f * innerHeight * .5).toFixed(1) + 'px) rotate(' + (dir * f * 22).toFixed(1) + 'deg)' : '';
    w.style.opacity = f ? (1 - seg(f, .4, 1)).toFixed(3) : '';
  });
  const away = seg(b, .27, .4);        // the rhyme and the twist step aside for it
  rH2.style.opacity = (1 - away).toFixed(3);
  const qk = ease(seg(b, .05, .19));
  qMark.style.opacity = (seg(b, .05, .1) * (1 - seg(b, .4, .54))).toFixed(3);
  qMark.style.transform = 'translate(-50%,-50%) rotate(' + (-6 * qk).toFixed(1) + 'deg) scale(' + (1 + 1.6 * (1 - qk)).toFixed(3) + ')';
  qMark.style.filter = 'blur(' + (8 * (1 - qk)).toFixed(1) + 'px)';
  const lk = ease(seg(b, .4, .8));
  lady.style.opacity = seg(b, .4, .56).toFixed(3);
  const swap = seg(b, .4, .56);         // the show's spotlight and podium ring go with Dayo; the gloom comes in with her
  rStack.style.setProperty('--stage', (1 - swap).toFixed(3));
  $('rGloom').style.opacity = (swap * (1 - seg(p, .72, .8))).toFixed(3);   // the fog lingers until the sign has come through it
  lady.style.transform = 'scale(' + lerp(1.1, 1, lk).toFixed(4) + ')';
  tear(lady, ease(seg(b, .62, .72)), seg(p, .61, .67), seg(p, .615, .68));   // she tears; both halves fall as the camera starts to pull back
  if (lastB < .62 && b >= .62){ rStick.classList.remove('shake'); void rStick.offsetWidth; rStick.classList.add('shake'); }
  lastB = b;
  let gone = 0;
  rcards.forEach((c, i) => {
    const k = ease(seg(p, rT[i], rT[i] + .06));
    const d = Math.max(0, i - gone);          // depth in what's left of the stack
    gone += k;
    const x = rDir[i] * k * 135, r = rDir[i] * k * 24;
    c.style.transform = 'translate(' + x.toFixed(1) + '%,' + (-Math.min(d, 3) * 26).toFixed(1) + 'px) rotate(' + r.toFixed(1) + 'deg) scale(' + (1 - Math.min(d, 4) * .045).toFixed(3) + ')';
    c.style.opacity = (k >= 1 ? 0 : d > 3.5 ? 0 : 1 - seg(k, .7, 1)).toFixed(3);
    c.style.zIndex = RL + 1 - i;
  });
  const md = Math.max(0, RL - gone), m = $('mCard');
  m.style.transform = 'translateY(' + (-Math.min(md, 3) * 26).toFixed(1) + 'px) scale(' + (1 - Math.min(md, 4) * .045).toFixed(3) + ')';
  m.style.opacity = md > 3.5 ? 0 : (1 - seg(b, .4, .56)).toFixed(3);
  $('mBubble').style.opacity = (seg(p, .26, .29) * (1 - seg(p, .38, .41))).toFixed(3);

  /* centre stage (desktop): the rhyme steps aside and the card walks to the middle */
  const cen = centreMQ.matches ? ease(seg(p, .4, .48)) : 0;
  const dx = (rCam.clientWidth / 2 - (rStack.offsetLeft + rStack.offsetWidth / 2)) * cen;
  const dy = (rCam.clientHeight * .44 - (rStack.offsetTop + rStack.offsetHeight / 2)) * cen;
  rStack.style.transform = cen ? 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + (1 + .06 * cen).toFixed(3) + ')' : '';
  rText.style.transform = cen ? 'translateX(' + (-8 * cen).toFixed(2) + 'vw)' : '';
  rText.style.opacity = (1 - cen).toFixed(3);
  $('rCap').style.opacity = (seg(p, .49, .51) * (1 - away)).toFixed(3);
  /* rejected: a red loss light floods the shot, then drains */
  $('rWash').style.opacity = (seg(p, .5, .52) * (1 - seg(p, .56, .61)) * .9).toFixed(3);
  if (lastR < .5 && p >= .5){ rStick.classList.remove('shake'); void rStick.offsetWidth; rStick.classList.add('shake'); }

  /* the pull-back: the camera shrinks onto the big screen's slot; the studio settles in behind at a slower rate (parallax) */
  /* ...then, for the first move, it pushes back in until the screen fills --Z of the view (sitting a little low, clear of the slate) */
  const pull = easeIO(seg(p, .61, .84)), push = easeIO(seg(q, .3, .7));
  const W = rStick.clientWidth, H = rStick.clientHeight, S = rSlot.offsetWidth / W;
  const Z = parseFloat(getComputedStyle(rStick).getPropertyValue('--Z')) || .65;
  const sc = lerp(1 + (S - 1) * pull, Z, push);
  const cx = lerp(rSlot.offsetLeft * pull, (W - W * Z) / 2, push), cy = lerp(rSlot.offsetTop * pull, (H - H * Z) * .6, push);
  rCam.style.transform = pull ? 'translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px) scale(' + sc.toFixed(4) + ')' : '';
  rCam.style.borderRadius = pull ? (6 * pull / sc).toFixed(1) + 'px' : '';
  $('studio').style.transform = pull ? 'scale(' + (1.3 - .3 * pull + .16 * push).toFixed(4) + ')' : '';
  /* as the camera pushes in, the players step out to either side of the screen so they stay in shot,
     wherever the space beside the screen is wide enough for a podium (not on narrow phones) */
  const sS = 1.3 - .3 * pull + .16 * push, side = (W - W * Z) / 2;
  rPods.forEach((pd, i) => {
    const w = pd.offsetWidth, c = pd.offsetLeft + w / 2, xs = i ? W - side / 2 : side / 2;
    const d = push && w * sS < side - 16 ? (W / 2 + (xs - W / 2) / sS - c) * push : 0;
    pd.style.translate = d ? d.toFixed(1) + 'px 0' : '';
  });
  const fr = $('stFrame'), fx = cx, fy = cy;
  fr.style.left = (fx - 12) + 'px'; fr.style.top = (fy - 12) + 'px';
  fr.style.width = (rStick.clientWidth * sc + 24) + 'px'; fr.style.height = (rStick.clientHeight * sc + 24) + 'px';
  fr.style.opacity = seg(p, .62, .7).toFixed(3);
  rLayers.forEach(([els, a, b, sine]) => { const o = sine ? sineIO(seg(p, a, b)) : seg(p, a, b); els.forEach(e => e.style.opacity = o.toFixed(3)); });

  /* the big screen's sign powers up while the camera pulls back: bulbs, wordmark, box and backdrop, the line; then the house lights go gold */
  /* headlights in the mist: white bulbs, then the words "Make A Move", fade in slowly through the fog while the pieces fall;
     the words close up into the logotype as the mist clears, the box and the screen come in, and the colour arrives last */
  const tvs = $('onTv'), hue = seg(p, .78, .84);
  tvs.style.opacity = p > FZ ? 1 : 0;
  tvs.style.setProperty('--lights', easeIO(seg(p, .62, .71)).toFixed(3));
  tvs.style.setProperty('--tx', easeIO(seg(p, .645, .735)).toFixed(3));
  tvs.style.setProperty('--join', easeIO(seg(p, .7, .79)).toFixed(3));
  tvs.style.setProperty('--mist', (1 - seg(p, .72, .8)).toFixed(3));
  tvs.style.setProperty('--bg', seg(p, .74, .79).toFixed(3));
  tvs.style.setProperty('--line', ease(seg(p, .77, .82)).toFixed(3));
  tvs.style.setProperty('--hue', hue.toFixed(3));
  tvs.classList.toggle('lit', hue >= 1);
  rStick.classList.toggle('lit', p >= .85);
  /* the first move: the light show plays once each time you arrive, the house dims, the question comes up on the screen */
  if (q > .02) rStick.classList.add('flood'); else if (q <= 0) rStick.classList.remove('flood');
  rStick.style.setProperty('--dk', (seg(q, .28, .6) * .7).toFixed(3));
  tvs.classList.toggle('ask', q >= .7);
  lastR = p;
}

/* ---------- sound: a handful of show cues, synthesised with Web Audio (no files to load) ----------
   Browsers only allow audio after a tap or key press, so the first one anywhere on the page unlocks it.
   A cue asked for while audio is still locked is skipped, never queued, so nothing plays late */
const Snd = (() => {
  let ctx = null, on = true, buf = null;
  function get(){
    if (!ctx){ const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ctx = new C(); } catch (_) { return null; } }
    return ctx;
  }
  function tone(c, f, t, d, type = 'sawtooth', v = .1, f2 = 0, cut = 2400){
    const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter(), t0 = c.currentTime + t;
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
    lp.type = 'lowpass'; lp.frequency.value = cut;
    g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + .015); g.gain.exponentialRampToValueAtTime(.0001, t0 + d);
    o.connect(lp).connect(g).connect(c.destination); o.start(t0); o.stop(t0 + d + .05);
  }
  /* filtered noise: a = where the peak sits (0–1 of the length), so .9 is a riser and .03 a hit */
  function noise(c, t, d, v, f0, f1, q = 1, a = .9){
    if (!buf){ buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const x = buf.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(), t0 = c.currentTime + t;
    s.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t0); bp.frequency.exponentialRampToValueAtTime(f1, t0 + d);
    g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + Math.max(.005, d * a)); g.gain.exponentialRampToValueAtTime(.0001, t0 + d);
    s.connect(bp).connect(g).connect(c.destination); s.start(t0); s.stop(t0 + d + .05);
  }
  const C4 = [261.63, 329.63, 392, 523.25];
  const CUES = {
    /* the swipe scene and the studio: one cue per beat of the animation (fired from rant()) */
    swipe(c){ noise(c, 0, .24, .09, 2400, 500, 1.2, .25); },
    ping(c){ tone(c, 1318.5, 0, .14, 'triangle', .06); tone(c, 1760, .09, .22, 'triangle', .05); },
    buzz(c){ tone(c, 98, 0, .5, 'square', .05, 92, 700); tone(c, 104, 0, .5, 'sawtooth', .04, 96, 700); noise(c, 0, .18, .12, 300, 120, .8, .03); },
    slam(c){ tone(c, 62, 0, .55, 'sine', .5, 30); noise(c, 0, .3, .16, 3200, 700, .7, .02); tone(c, 466.16, .02, .35, 'sawtooth', .035, 440, 1600); },
    rip(c){ noise(c, 0, .38, .2, 2200, 5200, .7, .12); noise(c, .14, .2, .12, 4200, 2600, .9, .1); },
    fall(c){ tone(c, 620, 0, .8, 'sine', .045, 110); noise(c, 0, .7, .06, 1400, 260, 1, .4); },
    bulbs(c){ [0, .07, .16, .22, .34, .41].forEach((t, i) => noise(c, t, .03, .07 + i * .01, 5200, 4000, 3, .05)); tone(c, 120, .1, 1.2, 'triangle', .018, 0, 600); },
    sign(c){ [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(c, f, i * .07, .9, 'triangle', .035)); noise(c, .1, 1.1, .04, 8000, 5000, .5, .2); },
    /* the light show: a swell under it and a whoosh per floodlight, on the beams' own delays; a hit when it settles */
    flood(c){
      tone(c, 55, 0, 2.7, 'sawtooth', .035, 110, 700);
      noise(c, 0, 2.7, .06, 600, 6000, .6, .9);
      [0, .06, .12, .3].forEach(d => { noise(c, d + .2, .9, .08, 500, 2800, 1.6, .5); noise(c, d + 1.2, .8, .06, 2800, 700, 1.6, .5); });
      tone(c, 70, 2.7, .8, 'sine', .35, 38); noise(c, 2.7, .6, .1, 6000, 2600, .6, .03);
    },
    push(c){ noise(c, 0, 1, .07, 300, 2400, 1.1, .85); tone(c, 147, 0, 1, 'sine', .03, 294); },
    /* the question comes up: a low, sustained sting, then a tick */
    ask(c){ [98, 146.83, 196, 293.66].forEach(f => tone(c, f, 0, 1.6, 'sawtooth', .03, 0, 900)); tone(c, 49, 0, 1, 'sine', .3, 45); tone(c, 1568, .25, .08, 'square', .025, 0, 3000); },
    lock(c){ tone(c, 196, 0, .16, 'square', .07, 98, 1200); tone(c, 784, 0, .09, 'triangle', .05); },
    /* entering the show: a whoosh rises for 1.1s, then the boom, a splash and a brass-like stab on the downbeat */
    enter(c){
      noise(c, 0, 1.1, .2, 400, 7000, 1.4, .92);
      tone(c, 110, 0, 1.1, 'sawtooth', .035, 220, 900);
      tone(c, 72, 1.1, .9, 'sine', .55, 34);
      noise(c, 1.1, .7, .22, 6000, 2500, .7, .03);
      C4.forEach(f => tone(c, f, 1.1, .95, 'sawtooth', .045, 0, 3200));
    },
    reveal(c, good){ (good ? [659.25, 987.77] : [392, 369.99]).forEach((f, i) => tone(c, f, i * .09, .35, 'triangle', .09)); },
    roll(c){ for (let i = 0; i < 30; i++) noise(c, i * .07, .06, .04 + i * .006, 2600, 2200, .8, .08); },
    win(c){
      C4.forEach((f, i) => tone(c, f, i * .11, .28, 'square', .05, 0, 3000));
      C4.concat(659.25 * 2).forEach(f => tone(c, f, .48, 1.4, 'sawtooth', .04, 0, 3600));
      tone(c, 72, .48, .7, 'sine', .45, 40);
      noise(c, .48, 1, .16, 7000, 3000, .6, .03);
    },
    lose(c){ [[392, 370], [370, 349], [349, 330], [330, 196]].forEach(([a, b], i) => tone(c, a, i * .42, i < 3 ? .38 : 1.2, 'sawtooth', .07, b, 900)); }
  };
  return {
    unlock(){ const c = get(); if (c && c.state === 'suspended') c.resume().catch(() => {}); },
    play(n, ...a){
      if (!on) return;
      const c = get(); if (!c) return;
      if (c.state === 'running') { try { CUES[n](c, ...a); } catch (_) {} return; }
      const t = performance.now();   // locked: try to resume, and play only if that happens straight away (inside the tap)
      c.resume().then(() => { if (performance.now() - t < 250) try { CUES[n](c, ...a); } catch (_) {} }).catch(() => {});
    },
    toggle(){ on = !on; return on; },
    set(v){ on = !!v; }
  };
})();
/* Events that can count as the user's go-ahead for audio. On touch screens the browser only grants it when the finger
   lifts (pointerup / touchend / click), never on pointerdown, so listening to pointerdown alone left phones silent. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
const onGesture = fn => GESTURES.forEach(t => addEventListener(t, e => { if (t !== 'pointerdown' || e.pointerType === 'mouse') fn(); }, { passive:true }));
/* iOS: let page audio play with the ringer switch on silent, like a video would (Safari 16.4+) */
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
/* the music primes its tracks first: some browsers spend a tap's go-ahead on the first audio started in it */
onGesture(() => { Music.unlock(); Snd.unlock(); });
/* ---------- background music ----------
   Silent over the hero. Past it, "Broken Inside" plays under the swipe scene and the heartbreak; when the big screen's
   sign comes on (rant p .62) it crossfades to the game-show track, which carries on down the page. Scrolling back
   reverses it. Both run through Web Audio gains (so fades and volume also work on iOS). Browsers only start audio after
   a tap or key press: until then the sound button glows, and the music starts on the first one. Level and on/off persist. */
const Music = (() => {
  const SRC = { sad:'Assets/music/Faster_Version-2024-10-28_-_Broken_Inside_-_www.FesliyanStudios.com.mp3', game:'Assets/music/paulyudin-game-game-music-573991.mp3' };
  const MAX = .5;   // the slider's top end: still background level
  let ctx = null, master = null, want = null, cur = null, unlocked = false, vol = .5, muted = false;
  const el = {}, gn = {}, stopT = {};
  function init(){
    if (ctx) return true;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return false;
    try { ctx = new C(); } catch (_) { return false; }
    master = ctx.createGain(); master.connect(ctx.destination);
    Object.keys(SRC).forEach(k => {
      const a = new Audio(SRC[k]); a.loop = true; a.preload = 'none';
      const g = ctx.createGain(); g.gain.value = 0;
      ctx.createMediaElementSource(a).connect(g).connect(master);
      el[k] = a; gn[k] = g;
    });
    level(); return true;
  }
  function level(){ if (master) master.gain.setTargetAtTime(muted ? 0 : vol * MAX, ctx.currentTime, .08); }
  function go(k){
    cur = k; const t = ctx.currentTime;
    Object.keys(SRC).forEach(n => {
      const g = gn[n].gain, on = n === k, d = on ? (k === 'game' && n === 'game' ? 2.5 : 2) : 1.6;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(on ? 1 : 0, t + d);
      clearTimeout(stopT[n]);
      if (on){ if (el[n].paused) el[n].play().catch(() => {}); }
      else stopT[n] = setTimeout(() => { if (cur !== n) el[n].pause(); }, d * 1000 + 100);
    });
  }
  return {
    zone(k){ want = k; if (unlocked && ctx && k !== cur) go(k); hint(); },
    unlock(){
      if (!init()) return;
      if (unlocked){ if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }   // iOS suspends audio when the tab is backgrounded
      /* iOS lets a media element play later (from a scroll) only if play() was first called inside a tap: prime both tracks now.
         Their gains are at 0, and the pause straight after keeps them from downloading until they are needed. */
      Object.keys(SRC).forEach(n => { const a = el[n]; if (a.paused && n !== cur){ a.play().catch(() => {}); a.pause(); } });
      /* only count as unlocked once the browser has really started audio; otherwise the next tap tries again */
      ctx.resume().then(() => { if (unlocked || ctx.state !== 'running') return; unlocked = true; if (want) go(want); hint(); }).catch(() => {});
    },
    setVol(v){ vol = v; level(); },
    setMuted(m){ muted = m; level(); },
    waiting(){ return !unlocked && !!want && !muted; }
  };
})();
const SoundUI = (() => {
  const wrap = document.querySelector('.sound'), btn = $('sndBtn'), panel = $('sndPanel'), range = $('sndVol'), mute = $('sndMute');
  let muted = localStorage.getItem('mm_mute') === '1';
  const v0 = parseInt(localStorage.getItem('mm_vol') ?? '50', 10);
  range.value = isNaN(v0) ? 50 : v0;
  function setMuted(m){
    muted = m; localStorage.setItem('mm_mute', m ? '1' : '0');
    Music.setMuted(m); Snd.set(!m);
    wrap.classList.toggle('muted', m);
    mute.setAttribute('aria-pressed', String(m)); mute.textContent = m ? 'Turn sound on' : 'Turn sound off';
    $('snd').setAttribute('aria-pressed', String(!m));
    btn.setAttribute('aria-label', m ? 'Sound settings, sound off' : 'Sound settings');
    hint();
  }
  function open(o){ panel.hidden = !o; btn.setAttribute('aria-expanded', String(o)); if (o) range.focus(); }
  btn.addEventListener('click', () => open(panel.hidden));
  range.addEventListener('input', () => { const v = range.value / 100; Music.setVol(v); localStorage.setItem('mm_vol', range.value); if (v > 0 && muted) setMuted(false); });
  mute.addEventListener('click', () => setMuted(!muted));
  document.addEventListener('pointerdown', e => { if (!panel.hidden && !wrap.contains(e.target)) open(false); });
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden){ open(false); btn.focus(); } });
  Music.setVol(range.value / 100); setMuted(muted);
  return { setMuted, muted: () => muted };
})();
function hint(){ const b = document.getElementById('sndBtn'); if (b) b.classList.toggle('hint', Music.waiting()); }


/* ---------- content: five things that matter, one question on each ---------- */
const PRI = [
  { id:'family',   label:'Family',               title:'Family first. Noted.' },
  { id:'values',   label:'Values',               title:'Values first. Noted.' },
  { id:'finances', label:'Finances',             title:'Money talk first. Noted.' },
  { id:'ambition', label:'Ambition',             title:'Ambition first. Noted.' },
  { id:'intimacy', label:'Attention & intimacy', title:'Closeness first. Noted.', lower:'attention and intimacy' }
];
/* options run in order, so a near answer earns half: 'theirs' is the sample contestant's answer */
const BANK = {
  family:   { cat:'Family',               text:'How soon would you like children?',            options:['Within the next few years', 'Someday, no rush', 'Not for me'], theirs:0 },
  values:   { cat:'Values',               text:'A big disagreement. What do you do?',          options:['Talk it out tonight', 'Sleep on it, then talk', 'Ask someone we both trust'], theirs:1 },
  finances: { cat:'Finances',             text:'After marriage, your money is…',               options:['All shared', 'Shared, plus personal pots', 'Kept separate'], theirs:1 },
  ambition: { cat:'Ambition',             text:'Your partner lands a dream job abroad. You…',  options:['Pack my bags', 'Try long distance first', 'Ask them to stay'], theirs:1 },
  intimacy: { cat:'Attention & intimacy', text:'How much undivided time do you need together?', options:['Every day, phones down', 'A few evenings a week', 'Weekends are plenty'], theirs:0 }
};
const KEYS = PRI.map(p => p.id), N = KEYS.length, LETTERS = 'ABCDE', THRESHOLD = 70;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const optHTML = (i, label, cls = '', attrs = '', tags = '') =>
  '<button type="button" class="opt' + cls + '"' + attrs + '><span class="k" aria-hidden="true">' + LETTERS[i] + '</span><span>' + esc(label) + '</span>' + tags + '</button>';

/* ---------- 2c · the first move, on the big screen (the timeline is in rant()): the answer locks ---------- */
const fmOpts = $('fmOpts');
fmOpts.innerHTML = PRI.map((p, i) => optHTML(i, p.label, '', ' data-pri="' + p.id + '"')).join('');
fmOpts.addEventListener('click', e => {
  const kbd = e.detail === 0;   // a key press, not a tap: only then does focus follow
  const b = e.target.closest('.opt');
  if (!b || fmOpts.dataset.locked) return;
  fmOpts.dataset.locked = '1';
  const p = PRI.find(x => x.id === b.dataset.pri);
  [...fmOpts.children].forEach(o => { o.disabled = true; o.classList.toggle('dim', o !== b); });
  b.classList.add('final');
  Snd.play('lock');
  // TODO analytics: record an anonymous 'first_move' event with the choice. It only shapes this page; it's never stored or sent.
  g.pri = p.id; resetRound();
  setTimeout(() => {
    $('fmChoice').textContent = p.label;
    $('fmTitle').textContent = p.title;
    $('fmWhy').textContent = 'Your sample round will weigh ' + (p.lower || p.label.toLowerCase()) + ' questions most, just like the real show.';
    $('fmAsk').hidden = true; $('fmLocked').hidden = false;
    if (kbd) $('fmPlay').focus({ preventScroll:true });
  }, 1000);
});
$('fmPlay').addEventListener('click', () => {
  resetRound();
  enterShow();
  $('show').scrollIntoView({ behavior:'smooth', block:'start' });
});

/* ---------- 5 · the show ---------- */
const show = $('show'), gs = $('gs'), gsBody = $('gsBody');
let showSeen = false;
/* the entrance: replays every time "Play your round" sends you here; plays once if you scroll in on your own */
function enterShow(){
  showSeen = true;
  show.classList.remove('enter', 'win', 'lose', 'hold'); void show.offsetWidth; show.classList.add('enter');
  Snd.play('enter');
}
new IntersectionObserver(es => { if (es[0].isIntersecting && !showSeen) enterShow(); }, { threshold:.3 }).observe(show);

const g = { pri:null, q:0, picked:null, phase:'ask', score:0, earned:0, gain:0, suspense:'locked' };
let gTimers = [];
const gLater = (fn, ms) => gTimers.push(setTimeout(fn, ms));
/* your top priority comes first and weighs most (3, 2, then 1 each). With no priority picked, every question
   counts equally: no hidden bias the visitor didn't choose */
function round(){
  const p = g.pri, order = p ? [p].concat(KEYS.filter(k => k !== p)) : KEYS, W = p ? [3, 2, 1, 1, 1] : [1, 1, 1, 1, 1];
  return order.map((k, i) => Object.assign({ key:k, weight:W[i] }, BANK[k]));
}
const note = w => !g.pri ? 'counts equally' : w === 3 ? 'your top priority, counts most' : w === 2 ? 'counts more' : 'counts less';
const pos = pct => 'calc(24px + (100% - 48px) * ' + pct / 100 + ')';
function meter(){
  const over = g.score >= THRESHOLD, m = $('meter');
  $('gsScore').textContent = g.score + '%';
  m.setAttribute('aria-valuenow', g.score);
  m.setAttribute('aria-valuetext', g.score + '% compatible, ' + (over ? 'over the line' : 'the line is 70%'));
  m.classList.toggle('over', over);
  $('mFill').style.width = pos(g.score);
  $('couple').style.left = pos(g.score);
  $('mLine').style.left = pos(THRESHOLD);
}
function render(){
  const inside = gs.contains(document.activeElement);
  const r = round(), q = r[g.q], asking = g.phase === 'ask' || g.phase === 'locked' || g.phase === 'reveal';
  $('gsProg').textContent = asking ? 'Question ' + (g.q + 1) + ' of ' + N : 'Final';
  meter();
  if (asking){
    const opts = q.options.map((label, i) => {
      const mine = g.picked === i && g.phase !== 'ask', theirs = g.phase === 'reveal' && q.theirs === i;
      const dim = g.phase !== 'ask' && !mine && !theirs;
      return optHTML(i, label, (mine ? ' mine' : '') + (theirs ? ' theirs' : '') + (dim ? ' dim' : ''),
        ' data-pick="' + i + '"' + (g.phase !== 'ask' ? ' disabled' : '') + (i === 0 && g.phase === 'ask' ? ' data-focus' : ''),
        (theirs ? '<span class="tag them">Their answer</span>' : '') + (mine ? '<span class="tag you">You</span>' : ''));
    }).join('');
    const foot = g.phase === 'locked' ? '<p class="gs-lockline" role="status">Answer locked.</p>'
      : g.phase === 'reveal' ? '<span class="gs-gain" role="status">+' + g.gain + '%</span>' : '';
    gsBody.innerHTML = (g.phase === 'ask' ? '<p class="yourmove">Your move: <em>tap an answer</em></p>' : '') + '<p class="gs-cat">' + esc(q.cat) + ' (' + note(q.weight) + ')</p><h3 class="gs-q">' + esc(q.text) + '</h3>' +
      '<div class="opts">' + opts + '</div><div class="gs-foot">' + foot + '</div>';
  } else if (g.phase === 'move'){
    gsBody.innerHTML = '<div class="gs-center"><p class="gs-lead">Five questions down. One move left.</p><button type="button" class="gbtn lg" data-act="move" data-focus>Make your move</button></div>';
  } else if (g.phase === 'suspense'){
    gsBody.innerHTML = '<div class="gs-center" role="status">' + (g.suspense === 'locked'
      ? '<span class="big gs-locked">Locked</span>' : '<span class="big gs-breath">Hold your breath.</span>') + '</div>';
  } else {
    /* every ending points to the waitlist; playing again is the quiet option */
    gsBody.innerHTML = g.score >= THRESHOLD
      ? '<div class="gs-center" role="status"><span class="big gs-match">It\'s a match</span><p class="gs-lead">They chose you, too.</p>' +
        '<a class="cta" href="#waitlist" data-focus>Find your match</a><button type="button" class="linkbtn" data-act="again">Play again</button></div>'
      : '<div class="gs-center" role="status"><span class="big gs-miss">Not this time</span><p>You didn\'t cross the line, so you just dodged a mismatch. In the real show, your next round is someone new.</p>' +
        '<a class="cta" href="#waitlist" data-focus>Find your match</a><button type="button" class="linkbtn" data-act="again">Play again</button></div>';
  }
  /* keep keyboard focus in the console as its buttons are replaced */
  if (inside){ const f = gsBody.querySelector('[data-focus]'); if (f) f.focus({ preventScroll:true }); else gs.querySelector('#snd').focus({ preventScroll:true }); }
}
/* weighted compatibility: agreement on each question counts by its weight, so missing a heavy question costs far more */
function pick(i){
  if (g.phase !== 'ask') return;
  const r = round(), q = r[g.q], d = Math.abs(i - q.theirs), agree = d === 0 ? 1 : d === 1 ? .5 : 0;
  const total = r.reduce((s, x) => s + x.weight, 0), earned = g.earned + q.weight * agree, score = Math.round(100 * earned / total);
  g.picked = i; g.phase = 'locked'; Snd.play('lock'); render(); bump(i);
  gLater(() => { g.phase = 'reveal'; g.gain = score - g.score; g.score = score; g.earned = earned; Snd.play('reveal', agree > 0); render(); popTheirs();
    gLater(next, 1300);   // a beat to see their answer and the gain, then the next question rolls in on its own
  }, 800);
}
/* ---------- card motion, after an iOS pull-to-refresh: cards linked by springs ----------
   Each card chases the one above it, so it starts a beat later, the gaps stretch as the stack speeds up and close
   as it lands, and every card overshoots ~10% and settles. Translation only, no scaling. */
const SPRING = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out';
const tiles = () => [...gsBody.querySelectorAll('.opts .opt')];
/* picking a card: it pops, and the others are shoved away from it and spring back, farther ones a beat later */
const OUTK = 'cubic-bezier(.2, .8, .3, 1)', INOUT = 'cubic-bezier(.45, 0, .35, 1)';
function bump(i){
  tiles().forEach((t, j) => {
    const d = j - i, dim = t.classList.contains('dim') ? .32 : 1;
    if (!d) t.animate([{ transform:'scale(1)', easing:OUTK }, { transform:'scale(1.035)', offset:.3, easing:INOUT }, { transform:'scale(.995)', offset:.65, easing:INOUT }, { transform:'scale(1)' }],
      { duration:560 });
    else { const s = Math.sign(d) * 7;
      t.animate([{ transform:'none', opacity:1, easing:OUTK }, { transform:'translateY(' + s + 'px)', offset:.28, easing:INOUT }, { transform:'translateY(' + (-s * .22) + 'px)', offset:.65, easing:INOUT }, { transform:'none', opacity:dim }],
        { duration:620, delay:(Math.abs(d) - 1) * 55, fill:'backwards' }); }
  });
}
function popTheirs(){
  const t = gsBody.querySelector('.opt.theirs');
  if (t) t.animate([{ transform:'scale(1)', easing:OUTK }, { transform:'scale(1.03)', offset:.32, easing:INOUT }, { transform:'scale(1)' }], { duration:520 });
}
/* "Next question": the old cards are pulled up and out as a chain, and the new ones rise into place behind them as a
   chain. Tuned against the reference: ~10% overshoot on every card, gaps stretching up to ~25% of the travel. */
const LEAD = { w:17, z:.58 }, LINK = { w:48, z:.62 }, OUT = { w:28, z:.9 }, RISE = 72, LIFT = -56;
let swap = null;
function chain(els, from, to, lead){
  return { els, y:els.map(() => from), v:els.map(() => 0), to, lead };
}
function stepChain(c, dt){
  for (let i = 0; i < c.els.length; i++){
    const p = i ? LINK : c.lead, tgt = i ? c.y[i - 1] : c.to;
    c.v[i] += (-p.w * p.w * (c.y[i] - tgt) - 2 * p.z * p.w * c.v[i]) * dt;
  }
  for (let i = 0; i < c.els.length; i++) c.y[i] += c.v[i] * dt;
}
const settled = c => c.y.every((y, i) => Math.abs(y - c.to) < .4 && Math.abs(c.v[i]) < 6);
const parts = root => [...root.querySelectorAll('.yourmove, .gs-cat, .gs-q, .opt, .gs-foot, .gs-center > *')];
function next(){
  if (swap) return;
  const oldHTML = gsBody.innerHTML, id = roundId;
  if (g.q < N - 1){ g.q++; g.picked = null; g.phase = 'ask'; } else g.phase = 'move';
  render();
  const ghost = document.createElement('div');
  ghost.className = 'gs-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true; ghost.innerHTML = oldHTML;
  gsBody.prepend(ghost); gsBody.classList.add('swap');
  const out = chain(parts(ghost), 0, LIFT, OUT), rise = chain(parts(gsBody).filter(el => !ghost.contains(el)), RISE, 0, LEAD);
  const paint = () => {
    out.els.forEach((el, i) => { el.style.transform = 'translateY(' + out.y[i].toFixed(2) + 'px)'; el.style.opacity = Math.max(0, 1 + out.y[i] / 24).toFixed(3); });
    rise.els.forEach((el, i) => { el.style.transform = 'translateY(' + rise.y[i].toFixed(2) + 'px)'; el.style.opacity = Math.min(1, Math.max(0, (RISE - rise.y[i]) / 46)).toFixed(3); });
  };
  paint();
  $('gsProg').animate([{ transform:'translateY(80%)', opacity:0 }, { transform:'none', opacity:1 }], { duration:600, delay:90, easing:SPRING, fill:'backwards' });
  Snd.play('swipe');
  const t0 = performance.now(), DELAY = 110; let last = t0, raf = 0;
  const finish = () => {
    cancelAnimationFrame(raf); swap = null;
    ghost.remove(); gsBody.classList.remove('swap');
    rise.els.forEach(el => { el.style.transform = ''; el.style.opacity = ''; });
  };
  const frame = now => {
    if (id !== roundId) return finish();          // replayed mid-swap
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    for (let k = 0, n = Math.ceil(dt * 240); k < n; k++){
      stepChain(out, dt / n);
      if (now - t0 > DELAY) stepChain(rise, dt / n);   // the new stack follows the old one up, a beat behind
    }
    paint();
    if (settled(rise) && out.y.every(y => y < LIFT * .7)) return finish();
    raf = requestAnimationFrame(frame);
  };
  swap = { finish };
  raf = requestAnimationFrame(frame);
}
function makeMove(){
  g.phase = 'suspense'; g.suspense = 'locked'; show.classList.add('hold'); Snd.play('roll'); render();
  gLater(() => { g.suspense = 'breath'; render(); }, 900);
  gLater(() => {
    const won = g.score >= THRESHOLD;
    g.phase = 'result'; show.classList.remove('hold'); show.classList.add(won ? 'win' : 'lose');
    Snd.play(won ? 'win' : 'lose');
    if (won){ confetti(); hearts(); }
    render();
  }, 2400);
}
let roundId = 0;
function resetRound(){
  roundId++;
  gTimers.forEach(clearTimeout); gTimers = [];
  Object.assign(g, { q:0, picked:null, phase:'ask', score:0, earned:0, gain:0, suspense:'locked' });
  show.classList.remove('win', 'lose', 'hold');
  render();
}
gs.addEventListener('click', e => {
  if (swap) return;   // cards are still landing
  const p = e.target.closest('[data-pick]'); if (p){ rail.classList.add('played'); return pick(+p.dataset.pick); }
  const a = e.target.closest('[data-act]'); if (!a) return;
  ({ next, move:makeMove, again:resetRound })[a.dataset.act]();
});
$('snd').addEventListener('click', () => SoundUI.setMuted(!SoundUI.muted()));

const fx = $('fx');
function hearts(){
  for (let i = 0; i < 16; i++){
    const h = document.createElement('i'), a = i / 16 * 6.283, d = 200 + Math.random() * 260;
    h.className = 'h'; h.style.setProperty('--fx', Math.cos(a) * d + 'px'); h.style.setProperty('--fy', Math.sin(a) * d + 'px');
    h.style.animationDelay = Math.random() * .2 + 's'; fx.append(h); setTimeout(() => h.remove(), 1600);
  }
}
function confetti(){
  const cols = ['#FF2D6F', '#FFB627', '#2F6BFF', '#2BD18B', '#F5F7FF'];
  for (let i = 0; i < 140; i++){
    const c = document.createElement('i');
    c.className = 'c'; c.style.left = Math.random() * 100 + '%'; c.style.background = cols[i % 5];
    c.style.setProperty('--dx', (Math.random() * 240 - 120) + 'px'); c.style.setProperty('--rr', (Math.random() * 900 + 300) + 'deg');
    c.style.animationDuration = (2.6 + Math.random() * 2.4) + 's'; c.style.animationDelay = Math.random() * 1.2 + 's';
    fx.append(c); setTimeout(() => c.remove(), 6400);
  }
}
render();

/* ---------- 7 · the sample invite ---------- */
const CHECK = '<svg class="ico" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-lucide="circle-check"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>';
$('invAct').addEventListener('click', e => {
  if (!e.target.closest('#invGo')) return;
  $('invAct').innerHTML = '<div class="inv-ok" role="status">' + CHECK + '<div><b>Date accepted</b><span>You\'ll plan it in your private channel.</span></div></div><a class="cta" href="#waitlist">Find your match</a>';
  $('invAct').querySelector('a').focus({ preventScroll:true });
});

/* ---------- the scroll engine ---------- */
/* lead: start the scene's clock while its top is still that fraction of a screen below the fold */
const prog = (el, lead = 0) => { const r = el.getBoundingClientRect(), l = innerHeight * lead, t = r.height - innerHeight + l; return t > 0 ? clamp((l - r.top) / t) : 0; };
const slate = $('slate'), rules = $('rules'), navs = [...document.querySelectorAll('.pill a')];
const pins = [...document.querySelectorAll('.pin')];

/* rundown: segment i runs from when its section fills half the screen to when the next one does */
const rail = $('rundown'), railTop = matchMedia('(max-width:600px), (max-height:500px)');
const segs = [...rail.querySelectorAll('a')].map(a => ({ a, sec: $(a.dataset.sec) }));
let railOn = -1, flashT = 0;
function rundown(rr){
  const vh = innerHeight, y = scrollY, maxY = Math.max(1, document.documentElement.scrollHeight - vh);
  const b = segs.map((s, i) => i ? clamp(s.sec.getBoundingClientRect().top + y - vh / 2, 0, maxY) : 0);
  b.push(maxY);
  let now = 0;
  segs.forEach((s, i) => { if (y >= b[i] && b[i] < maxY) now = i; });
  segs.forEach((s, i) => {
    const f = i < now ? 1 : i > now ? 0 : b[i + 1] > b[i] ? clamp((y - b[i]) / (b[i + 1] - b[i])) : 1;
    s.a.style.setProperty('--f', f.toFixed(3));
    s.a.classList.toggle('on', i === now);
    if (i === now) s.a.setAttribute('aria-current', 'step'); else s.a.removeAttribute('aria-current');
  });
  const line = railTop.matches ? 46 : vh / 2;
  rail.classList.toggle('paper', rr.top < line && rr.bottom > line);
  if (now !== railOn){
    if (railOn !== -1){ rail.classList.add('flash'); clearTimeout(flashT); flashT = setTimeout(() => rail.classList.remove('flash'), 1400); }
    railOn = now;
  }
}
/* a swipe portrait that fails to load is dropped, so the card shows its colour block instead of a broken image */
document.querySelectorAll('.scard:not(.lady) img').forEach(img => {
  img.addEventListener('error', () => img.remove());
  if (img.complete && !img.naturalWidth && img.getAttribute('src')) img.remove();
});
/* ---------- the waitlist ---------- */
const wl = $('waitlist'), wlDone = $('wlDone'), wlGo = $('wlGo');
const wlRules = {
  /* a name starts with a letter and holds only letters, spaces, hyphens, apostrophes and full stops (any script):
     this keeps links, markup and spreadsheet formulas (=, +, @) out of the responses sheet */
  name:    v => !v.trim() ? 'Enter your full name.'
              : v.trim().length > 80 || !/^\p{L}[\p{L}\p{M} '’.\-]*$/u.test(v.trim()) ? 'Use letters only, like Ada Okafor-Bello.' : '',
  email:   v => !v.trim() ? 'Enter your email address.'
              : v.trim().length <= 254 && /^[^\s@<>"=+\-][^\s@<>"]*@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(v.trim()) ? '' : 'Enter an email like name@example.com.'
};
const wlErrId = { name:'wlNameErr', email:'wlEmailErr' };
function wlCheck(k){
  const msg = wlRules[k](wl.elements[k].value);
  $(wlErrId[k]).textContent = msg;
  wl.elements[k].setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}
/* check a field when you leave it, but only once you've typed in it (or tried to submit): landing on the form
   puts the cursor in Full name, and clicking away from an untouched field shouldn't scold anyone.
   Once a field shows an error, it re-checks as you type, so the message clears the moment it's fixed */
const wlTouched = new Set();
let wlTried = false;
Object.keys(wlRules).forEach(k => {
  const el = wl.elements[k];
  el.addEventListener('focusout', () => { if (wlTried || wlTouched.has(k)) wlCheck(k); });
  el.addEventListener('input', () => {
    wlTouched.add(k);
    if (el.getAttribute('aria-invalid') === 'true') wlCheck(k);
  });
});
/* the waitlist goes through our own server: waitlist.php re-runs the honeypot and timing checks, verifies the
   Cloudflare Turnstile token, limits each IP, validates, and only then passes the sign-up to the Apps Script that
   writes the Sheet. Success is shown only when the server says ok; otherwise its message goes in the failure line. */
const WL_URL = '/waitlist.php';
/* on a local preview Turnstile's always-pass test key stands in (the real key only works on makeamoveshow.com) */
const TS_KEY = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '1x00000000000000000000AA' : '0x4AAAAAAGrIBrfZ91vnADlT';
const wlTsBox = $('wlTurnstile');
let tsId = null;
$('wlTs').value = String(Date.now());
window.onTurnstileLoad = () => {
  tsId = turnstile.render(wlTsBox, {
    sitekey: TS_KEY, action: 'waitlist', theme: 'dark', size: 'flexible', appearance: 'interaction-only',
    'before-interactive-callback': () => wlTsBox.classList.remove('idle'),
    'after-interactive-callback': () => wlTsBox.classList.add('idle')
  });
};
wlTsBox.classList.add('idle');
const tsToken = () => (tsId !== null && window.turnstile && turnstile.getResponse(tsId)) || '';
const tsReset = () => { if (tsId !== null && window.turnstile) turnstile.reset(tsId); };
class WlError extends Error {}
const submitWaitlist = async data => {
  const token = tsToken();
  if (!token) throw new WlError('One moment: we\'re still checking you\'re not a bot. Try again in a few seconds.');
  const body = new URLSearchParams({ name: data.name.trim(), email: data.email.trim(), website: data.website || '',
    ts: data.ts || '', 'cf-turnstile-response': token });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
  let res, reply = null;
  try {
    res = await fetch(WL_URL, { method:'POST', body, headers:{ Accept:'application/json' }, signal: ctl.signal });
    reply = await res.json().catch(() => null);
  } finally { clearTimeout(timer); tsReset(); }   /* a token works once: get a fresh one for the next try */
  if (!reply || reply.ok !== true) throw new WlError(reply && reply.message ? reply.message : '');
};
/* bot screening. This only stops bots that go through the page: anyone posting straight to the Google Form
   skips all of it (see the audit note in CLAUDE.md). A sign-up that fails screening gets the normal success
   screen but is never sent, so a bot learns nothing about which check caught it.
   - the honeypot (#wlSite) must be empty
   - a person must really have used the form: at least one trusted key, pointer or input event inside it
   - at least 3s from page load to submit (people take far longer; scripted fills take milliseconds)
   - each browser sends at most WL_MAX sign-ups a day, and re-sending identical details is a no-op */
const wlBorn = performance.now();
let wlHuman = false;
['keydown', 'pointerdown', 'input'].forEach(t => wl.addEventListener(t, e => { if (e.isTrusted) wlHuman = true; }, true));
const WL_MAX = 5, WL_LOG = 'mm_wl_log';
const wlLog = () => { try { const l = JSON.parse(localStorage.getItem(WL_LOG)) || []; return l.filter(x => Date.now() - x.t < 864e5); } catch (_) { return []; } };
const wlKey = d => [d.name.trim().toLowerCase(), d.email.trim().toLowerCase()].join('|');
function wlScreen(d){
  if (d.website) return 'bot';
  if (!wlHuman || performance.now() - wlBorn < 3000) return 'bot';
  const log = wlLog();
  if (log.some(x => x.k === wlKey(d))) return 'dupe';
  if (log.length >= WL_MAX) return 'bot';
  return 'ok';
}
function wlRemember(d){ try { localStorage.setItem(WL_LOG, JSON.stringify(wlLog().concat({ k: wlKey(d), t: Date.now() }))); } catch (_) {} }
let wlBusy = false;
wl.addEventListener('submit', async e => {
  e.preventDefault();
  if (wlBusy) return;
  wlTried = true;
  const bad = Object.keys(wlRules).filter(k => !wlCheck(k));
  if (bad.length){ wl.elements[bad[0]].focus(); return; }
  wlFail(false);
  wlBusy = true; wlGo.setAttribute('aria-disabled', 'true'); wlGo.textContent = 'Joining…';
  const data = Object.fromEntries(new FormData(wl));
  try {
    const verdict = wlScreen(data);
    if (verdict === 'ok'){ await submitWaitlist(data); wlRemember(data); }
    else await new Promise(r => setTimeout(r, 700));   /* same pause as a real send, so nothing gives it away */
    $('wlDoneH').textContent = 'You\'re on the list, ' + data.name.trim().split(/\s+/)[0] + '.';
    $('wlDoneP').textContent = 'We\'ll email ' + data.email.trim() + ' the moment we open.';
    wl.hidden = true; wlDone.hidden = false; wlDone.focus();
  } catch (err) {
    wlFail(true, err instanceof WlError ? err.message : '');
  } finally {
    wlBusy = false; wlGo.removeAttribute('aria-disabled'); wlGo.textContent = 'Join the waitlist';
  }
});
/* the small print doubles as the failure line, so a failed send is said where the eye already is */
const wlFine = wl.querySelector('.wl-fine'), wlFineText = wlFine.textContent;
function wlFail(on, msg){
  wlFine.textContent = on ? (msg || 'That didn\'t go through. Check your connection and try again.') : wlFineText;
  wlFine.style.color = on ? 'var(--move-soft)' : '';
  if (on) wlFine.setAttribute('role', 'alert'); else wlFine.removeAttribute('role');
}
$('wlEdit').addEventListener('click', () => { wlDone.hidden = true; wl.hidden = false; wl.elements.name.focus(); });
/* every "Find your match" lands on the form with the first field ready */
/* every "Find your match" lands on the form with the first field ready (delegated, so links the show adds later work too) */
document.addEventListener('click', e => {
  const a = e.target.closest('a[href="#waitlist"]'); if (!a) return;
  e.preventDefault();
  const target = wl.hidden ? wlDone : wl;
  /* centred when it fits; when it's taller than the screen (phones), its heading lines up just under the top bar */
  target.scrollIntoView({ behavior:'smooth', block: target.offsetHeight > innerHeight - 120 ? 'start' : 'center' });
  (wl.hidden ? wlDone : wl.elements.name).focus({ preventScroll:true });
  history.replaceState(null, '', '#waitlist');
});

/* ---------- invitations: after 3s idle, nudge an unanswered question once, or show "keep scrolling" ---------- */
let lastAct = performance.now();
const nudged = new Set(), moreCue = $('moreCue');
['scroll', 'pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => addEventListener(t, () => {
  lastAct = performance.now(); moreCue.classList.remove('on');
}, { passive:true }));
const onScreen = (el, min = 40) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > min && r.top < innerHeight - min; };
function nudge(opts){
  const card = opts.parentElement, line = card && card.querySelector('.yourmove');
  [opts, line].forEach(el => { if (!el) return; el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); });
  setTimeout(() => [opts, line].forEach(el => el && el.classList.remove('nudge')), 1200);
}
setInterval(() => {
  if (performance.now() - lastAct < 3000 || document.hidden) return;
  const fmLive = $('onTv').classList.contains('ask') && !fmOpts.dataset.locked && onScreen(fmOpts);
  const gsOpts = gsBody.querySelector('.opts'), gsLive = g.phase === 'ask' && onScreen(gsOpts);
  if (fmLive && !nudged.has('fm')){ nudged.add('fm'); nudge(fmOpts); }
  const k = 'q' + g.q + '-' + roundId;
  if (gsLive && !nudged.has(k)){ nudged.add(k); nudge(gsOpts); }
  const quiet = $('top').getBoundingClientRect().bottom > innerHeight * .5 || ($('onTv').classList.contains('ask') && onScreen($('tvq')))
    || onScreen(gs) || $('join').getBoundingClientRect().top < innerHeight;
  moreCue.classList.toggle('on', !quiet);
}, 500);

function update(){
  const hero = $('top'), hr = hero.getBoundingClientRect();
  hero.style.setProperty('--hp', clamp(-hr.top / hr.height).toFixed(3));
  const rp = rantProg(); rant(...rp);
  const sr = $('swipe').getBoundingClientRect();
  /* past "Cross the line together" (#show), once its bottom edge has risen above mid-screen, the music fades out */
  const past = $('show').getBoundingClientRect().bottom < innerHeight * .5;
  Music.zone(sr.top >= innerHeight * .5 || past ? null : (rp[0] >= .62 || sr.bottom < innerHeight) ? 'game' : 'sad');
  walls.forEach(w => w.update(prog(w.sec)));
  pins.forEach(sec => {
    const r = sec.getBoundingClientRect(), run = clamp(-r.top, 0, Math.max(0, r.height - innerHeight));
    sec.firstElementChild.style.setProperty('--gy', (-(run * .2) % 16).toFixed(1) + 'px');
  });
  const rr = rules.getBoundingClientRect();
  /* the slate turns to paper over every light section: Safety, and the programme pages How it works + How we find your match */
  const over = el => { const r = el.getBoundingClientRect(); return r.top < 60 && r.bottom > 60; };
  slate.classList.toggle('paper', over(rules) || over($('pitch')) || over($('gamerules')));
  rundown(rr);
  /* past Safety, no tab is lit: the verdict and the sign-up belong to no tab */
  const mid = innerHeight / 2;
  const at = rr.bottom < mid ? '' : rr.top < mid ? 'rules' : $('pitch').getBoundingClientRect().top < mid ? 'pitch' : 'top';
  navs.forEach(a => a.classList.toggle('on', a.dataset.sec === at));
}
let queued = false;
const onScroll = () => { if (!queued){ queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
addEventListener('scroll', onScroll, { passive:true });
let rt = 0;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { measure(); leds.forEach(l => l.build()); update(); }, 120); });

const ready = document.fonts && document.fonts.load ? document.fonts.load('900 100px "Big Shoulders Display"') : Promise.resolve();
ready.catch(() => {}).then(() => { measure(); leds.forEach(l => l.build()); update(); });
measure(); update();
})();
