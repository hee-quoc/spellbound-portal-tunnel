// =============================================================
// ripple.js — "ripple text": bold type whose edges splash out in sharp spikes.
// Every spike grows from the letter's edge and follows a direction FIELD:
//   concentric – round circles about the portal's vanishing point (the type looks spun, like FEARLESS)
//   parallel   – one fixed angle (the type looks blown sideways, like UNLOCK YOUR MAGIC)
//   radial     – straight out from the vanishing point (a burst)
// A spike only grows where the edge faces along the field, so the splash reads as motion in that direction.
// Thin slits are cut into the letters along the same field. Drawn as one 2D layer on top of the WebGL frame,
// so PNG / MP4 exports carry it. The layer is rebuilt only when a setting it uses changes.
// =============================================================
const RippleText = (() => {
  const FONT = '"SpellBound Sans", "Anton", Impact, "Arial Narrow", sans-serif';   // brand type (fonts/SpellBoundSans-Black.otf)
  let pg = null, cacheKey = '', layer = null;
  // an uploaded SVG (a wordmark, a logo) can stand in for the typed words
  let svgImg = null, svgVer = 0;
  function setSvg(text) {
    return new Promise(resolve => {
      text = String(text || '').trim();
      if (!/<svg[\s>]/i.test(text)) return resolve({ ok: false, msg: 'Upload a whole SVG file.' });
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.querySelector('svg');
      if (!svg || doc.querySelector('parsererror')) return resolve({ ok: false, msg: 'This SVG could not be read.' });
      let vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      if (vb.length !== 4 || vb.some(isNaN)) vb = [0, 0, parseFloat(svg.getAttribute('width')) || 512, parseFloat(svg.getAttribute('height')) || 512];
      const k = 2048 / Math.max(vb[2], vb[3]);
      svg.setAttribute('width', Math.round(vb[2] * k)); svg.setAttribute('height', Math.round(vb[3] * k)); svg.setAttribute('viewBox', vb.join(' '));
      const im = new Image();
      im.onload = () => { svgImg = im; svgVer++; cacheKey = ''; resolve({ ok: true, msg: 'SVG loaded' }); };
      im.onerror = () => resolve({ ok: false, msg: 'The browser could not draw this SVG.' });
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    });
  }
  function clearSvg() { svgImg = null; svgVer++; cacheKey = ''; }
  const maskCache = { key: '', A: null }, fieldCache = { key: '' };
  // the brand face loads on first use; rebuild the layer once it is ready so the type is never drawn in a fallback
  if (document.fonts && document.fonts.load) document.fonts.load('40px "SpellBound Sans"').then(() => { cacheKey = ''; maskCache.key = ''; fieldCache.key = ''; }).catch(() => {});

  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const lines = P => String(P.textBody || '').toUpperCase().split(/\n/).map(s => s.trim()).filter(Boolean);

  // unit direction of the field at (x, y); sign is free (the caller turns it to face out of the letter)
  function field(P, x, y, cx, cy) {
    if (P.textField === 'parallel') { const a = P.textAngle * Math.PI / 180; return [Math.cos(a), -Math.sin(a)]; }
    const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
    return P.textField === 'radial' ? [dx / l, dy / l] : [-dy / l, dx / l];   // concentric: tangent of the circle
  }

  function build(P, W, H, ink, phase) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const cx = W * (P.textCX ?? .5), cy = H * (P.textCY ?? .5);   // wave centre: dragged on the frame
    // 1. the type, laid out exactly like the reference generator: em = size × S × 1.6, every line scaled together
    //    if the widest runs past 84% of the frame, lines 0.92 em apart, the block centred, turned, then slanted
    const L = lines(P); if (!L.length && !svgImg) return c;
    const S = Math.min(W, H);
    if (svgImg) {
      // the uploaded artwork, fitted like the type (Type size = share of the largest fit), painted in the ink colour
      const iw = svgImg.naturalWidth || svgImg.width, ih = svgImg.naturalHeight || svgImg.height;
      const k = Math.min(W * .84 / iw, H * .84 / ih) * Math.min(1, Math.max(.05, P.textSize)), dw = iw * k, dh = ih * k;
      const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(dw)); t.height = Math.max(1, Math.round(dh));
      const tg = t.getContext('2d'); tg.drawImage(svgImg, 0, 0, t.width, t.height); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = ink; tg.fillRect(0, 0, t.width, t.height);
      g.drawImage(t, (W - t.width) / 2, (H - t.height) / 2);
      return glass(P, c, W, H, ink, cx, cy, phase || 0);
    }
    // Type size is a share of the largest block that fits: 1 = the widest line fills 84% of the width and the
    // block 84% of the height; every smaller value scales it down from there (so the slider always responds)
    g.font = `400 100px ${FONT}`;
    const wmax = Math.max(...L.map(t => g.measureText(t).width)) / 100, hmax = (L.length - 1) * .92 + 1;
    const fit = Math.min(W * .84 / wmax, H * .84 / hmax);
    let em = fit * Math.min(1, Math.max(.05, P.textSize));
    g.font = `400 ${em}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
    g.save(); g.translate(W / 2, H / 2); g.rotate((P.textRot || 0) * Math.PI / 180); g.transform(1, 0, Math.tan((P.textSkew || 0) * Math.PI / 180), 1, 0, 0);
    const lh = em * .92, y0 = -(L.length - 1) * lh / 2;
    L.forEach((t, i) => g.fillText(t, 0, y0 + i * lh));
    g.restore();
    return glass(P, c, W, H, ink, cx, cy, phase || 0);   // glass ripple is the look (the spike splash below is kept, unused)

    // 2. edge analysis on a smaller copy: edge pixels + outward normals (from the alpha gradient)
    const ds = Math.max(1, W / 520), aw = Math.ceil(W / ds), ah = Math.ceil(H / ds);
    const a = document.createElement('canvas'); a.width = aw; a.height = ah;
    const ag = a.getContext('2d', { willReadFrequently: true }); ag.drawImage(c, 0, 0, aw, ah);
    const px = ag.getImageData(0, 0, aw, ah).data, A = new Float32Array(aw * ah);
    for (let i = 0; i < A.length; i++) A[i] = px[i * 4 + 3] / 255;
    const at = (x, y) => (x < 0 || y < 0 || x >= aw || y >= ah) ? 0 : A[y * aw + x];
    const edges = [], inside = [];
    for (let y = 1; y < ah - 1; y++) for (let x = 1; x < aw - 1; x++) {
      if (at(x, y) < .5) continue;
      if (at(x - 1, y) < .5 || at(x + 1, y) < .5 || at(x, y - 1) < .5 || at(x, y + 1) < .5) edges.push(x, y); else inside.push(x, y);
    }
    const R = rng(P.textSeed * 977 + 13);
    const spikeLen = P.textSpike * S, nEdge = edges.length / 2;

    // a tapered wedge that follows the field from (x, y): `both` tapers at both ends (a slit), else only at the tip
    const wedge = (x, y, dir, len, w0, both) => {
      const K = 8, step = len / K, pts = [];
      let d = dir, X = x, Y = y;
      for (let k = 0; k <= K; k++) {
        const u = k / K, w = w0 * (both ? Math.sin(Math.PI * u) : Math.pow(1 - u, 1.25)), nx = -d[1], ny = d[0];
        pts.push([X + nx * w, Y + ny * w, X - nx * w, Y - ny * w]);
        let f = field(P, X, Y, cx, cy); if (f[0] * d[0] + f[1] * d[1] < 0) f = [-f[0], -f[1]];
        d = f; X += d[0] * step; Y += d[1] * step;
      }
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k <= K; k++) g.lineTo(pts[k][0], pts[k][1]);
      for (let k = K; k >= 0; k--) g.lineTo(pts[k][2], pts[k][3]);
      g.closePath(); g.fill();
    };

    // 3. spikes from the edges
    const count = Math.min(4000, Math.round(nEdge * P.textDensity * .05));   // a few spikes per letter edge
    g.fillStyle = ink;
    for (let s = 0; s < count; s++) {
      const e = Math.floor(R() * nEdge), ex = edges[e * 2], ey = edges[e * 2 + 1];
      // outward normal = down the alpha slope
      let nx = at(ex - 1, ey) - at(ex + 1, ey) + .5 * (at(ex - 1, ey - 1) + at(ex - 1, ey + 1) - at(ex + 1, ey - 1) - at(ex + 1, ey + 1));
      let ny = at(ex, ey - 1) - at(ex, ey + 1) + .5 * (at(ex - 1, ey - 1) + at(ex + 1, ey - 1) - at(ex - 1, ey + 1) - at(ex + 1, ey + 1));
      const nl = Math.hypot(nx, ny); if (nl < 1e-3) continue; nx /= nl; ny /= nl;
      const x = (ex + .5) * ds, y = (ey + .5) * ds;
      let d = field(P, x, y, cx, cy), align = d[0] * nx + d[1] * ny;
      if (align < 0) { d = [-d[0], -d[1]]; align = -align; }
      if (align < .2) continue;                                   // the edge runs along the field: no splash here
      const long = R() < .12 ? 1.9 : 1;
      const len = spikeLen * (.2 + .8 * Math.pow(R(), 1.6)) * Math.pow(align, .7) * long;
      if (len < 1.5) continue;
      const w0 = Math.max(1, len * (.1 + .1 * R()));
      wedge(x - d[0] * w0 * 1.6, y - d[1] * w0 * 1.6, d, len + w0 * 1.6, w0, false);
    }
    // 4. slits cut into the letters along the field
    const nIn = inside.length / 2, cuts = Math.round(Math.min(600, nIn * .0015) * P.textCut);
    g.globalCompositeOperation = 'destination-out';
    for (let s = 0; s < cuts && nIn; s++) {
      const e = Math.floor(R() * nIn), x = (inside[e * 2] + .5) * ds, y = (inside[e * 2 + 1] + .5) * ds;
      const d = field(P, x, y, cx, cy), len = spikeLen * (.4 + .8 * R()), w0 = Math.max(.8, len * (.05 + .05 * R()));
      wedge(x - d[0] * len / 2, y - d[1] * len / 2, d, len, w0, true);
    }
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  // GLASS RIPPLE — the Illustrator recipe in code (Effect > Distort > Glass with a ring texture):
  //   texture T = tanh(k · sin(phase)), k = 1 / Smoothness — near-square black/white bands with soft shoulders.
  //   Glass pushes each pixel by the texture's SLOPE, not its value: the push is strongest right on the band edges
  //   and fades inside a band, which is what turns the outlines "hairy" along each ring.
  //   Rings: phase = (distance to the centre + noise) — pushed along the radius. Linear: phase = position across
  //   straight stripes at one angle — pushed across the stripes. Burst: rays round the centre — pushed sideways.
  //   Scaling → textWave (ring spacing)   Distortion → textDistort   Smoothness → textSmooth   textRough → uneven rings
  // ring phase at radius r: with spread g > 0 the rings widen away from the centre like ripples on water
  // (spacing grows by g × the base spacing every quarter-frame), so the outer type tears less finely
  function ringPhase(r, per, g, S) {
    const R0 = .25 * S;
    return g > 1e-3 ? 2 * Math.PI * R0 / (g * per) * Math.log(1 + g * r / R0) : 2 * Math.PI * r / per;
  }

  function glass(P, c, W, H, ink, cx, cy, phase) {
    const g = c.getContext('2d', { willReadFrequently: true });
    // the flat type only changes with the words / size / turn: a travelling wave reuses it every frame
    const mk = [W, H, svgImg ? 'svg' + svgVer : P.textBody, P.textSize, P.textRot, P.textSkew].join('|');
    let A = maskCache.key === mk ? maskCache.A : null;
    if (!A) { const sd = g.getImageData(0, 0, W, H).data; A = new Uint8Array(W * H); for (let i = 0; i < A.length; i++) A[i] = sd[i * 4 + 3]; maskCache.key = mk; maskCache.A = A; fieldCache.key = ''; }
    const S = Math.min(W, H), k = S / 800, per = Math.max(3, P.textWave * S), w = 2 * Math.PI / per;   // reference: period 22 px at 800
    const kk = 1 / Math.max(.03, P.textSmooth), rough = (P.textRough ?? .2) * per * .5, amp = P.textDistort * S, lim = W - 1.001, limy = H - 1.001;
    // STATIC part, built once per setting: which pixels can receive ink (within the largest push of the type),
    // and for each of them its phase before time and the direction it is pushed in. A travelling wave then only
    // recomputes sin / tanh per pixel, so it runs at full resolution.
    const fk = [mk, P.textField, P.textAngle, P.textWave, P.textRough, P.textSmooth, P.textDistort, P.textSpread, P.textEllipse, cx.toFixed(2), cy.toFixed(2)].join('|');
    if (fieldCache.key !== fk) {
      const R = Math.ceil(amp * kk) + 2, near = new Uint8Array(W * H), tmp = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {           // dilate the type by R: rows, then columns (running counts)
        let run = 0; const row = y * W;
        for (let x = 0; x < W + R; x++) { if (x < W && A[row + x]) run++; if (x - 2 * R - 1 >= 0 && A[row + x - 2 * R - 1]) run--; const cxp = x - R; if (cxp >= 0 && cxp < W) tmp[row + cxp] = run > 0 ? 1 : 0; }
      }
      for (let x = 0; x < W; x++) {
        let run = 0;
        for (let y = 0; y < H + R; y++) { if (y < H && tmp[y * W + x]) run++; if (y - 2 * R - 1 >= 0 && tmp[(y - 2 * R - 1) * W + x]) run--; const cyp = y - R; if (cyp >= 0 && cyp < H) near[cyp * W + x] = run > 0 ? 1 : 0; }
      }
      // the letters' solid core: ink pixels with no paper within R — the ripple can never punch holes there
      const core = new Uint8Array(W * H); {
        // half the largest push: thick strokes keep a solid spine, edges still ripple, and no crack runs across
        const R = Math.max(1, Math.ceil((Math.ceil(amp * kk) + 2) * .5));
        const bgN = new Uint8Array(W * H), t2 = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) { let run = 0; const row = y * W;
          for (let x = 0; x < W + R; x++) { if (x < W && A[row + x] < 128) run++; if (x - 2 * R - 1 >= 0 && A[row + x - 2 * R - 1] < 128) run--; const xp = x - R; if (xp >= 0 && xp < W) t2[row + xp] = run > 0 ? 1 : 0; } }
        for (let x = 0; x < W; x++) { let run = 0;
          for (let y = 0; y < H + R; y++) { if (y < H && t2[y * W + x]) run++; if (y - 2 * R - 1 >= 0 && t2[(y - 2 * R - 1) * W + x]) run--; const yp = y - R; if (yp >= 0 && yp < H) bgN[yp * W + x] = run > 0 ? 1 : 0; } }
        for (let i = 0; i < core.length; i++) core[i] = A[i] >= 128 && !bgN[i] ? 1 : 0;
      }
      let n = 0; for (let i = 0; i < near.length; i++) n += near[i];
      const idx = new Int32Array(n), base = new Float32Array(n), UX = new Float32Array(n), UY = new Float32Array(n);
      const an = P.textAngle * Math.PI / 180, nx = Math.sin(an), ny = Math.cos(an);   // linear: across stripes running at the angle
      const rays = Math.max(8, Math.round(2 * Math.PI * S * .3 / per));
      let j = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (!near[i]) continue;
        const dx = x - cx, dy = y - cy;
        const nz = Math.sin(x * .05 / k + Math.sin(y * .037 / k) * 3) * Math.sin(y * .043 / k + Math.cos(x * .029 / k) * 2.5);
        let ph, ux, uy;
        if (P.textField === 'parallel') { ph = (dx * nx + dy * ny + rough * nz) * w; ux = nx; uy = ny; }
        else if (P.textField === 'radial') { const r = Math.hypot(dx, dy) || 1e-4; ph = (Math.atan2(dy, dx) + rough * nz / Math.max(r, per)) * rays; ux = -dy / r; uy = dx / r; }
        else {
          // rings can be stretched into ellipses (a one-line headline reads better with wide, flat rings)
          const ex = Math.max(.2, P.textEllipse || 1), q = Math.hypot(dx / ex, dy) || 1e-4;
          ph = ringPhase(q + rough * nz, per, P.textSpread || 0, S);
          let gx = dx / (ex * ex), gy = dy; const gl = Math.hypot(gx, gy) || 1e-4; ux = gx / gl; uy = gy / gl;
        }
        idx[j] = i; base[j] = ph; UX[j] = ux; UY[j] = uy; j++;
      }
      Object.assign(fieldCache, { key: fk, idx, base, UX, UY, core, out: g.createImageData(W, H) });
    }
    const { idx, base, UX, UY, core, out } = fieldCache, D = out.data; D.fill(0);
    const ri = parseInt(ink.slice(1, 3), 16), gi = parseInt(ink.slice(3, 5), 16), bi = parseInt(ink.slice(5, 7), 16);
    // the push as a function of phase, tabulated once per setting (no trig per pixel per frame)
    const NL = 4096, lk = kk + '|' + amp;
    if (fieldCache.lutKey !== lk) {
      const L = new Float32Array(NL + 1);
      for (let q = 0; q <= NL; q++) { const ph = q / NL * Math.PI * 2, t = Math.tanh(kk * Math.sin(ph)); L[q] = kk * (1 - t * t) * Math.cos(ph) * amp; }
      fieldCache.lut = L; fieldCache.lutKey = lk;
    }
    const LUT = fieldCache.lut, inv = NL / (Math.PI * 2);
    for (let j = 0; j < idx.length; j++) {
      let u = (base[j] - phase) * inv;   // the wave travelling out from the centre ("Sóng lan")
      u -= Math.floor(u / NL) * NL;
      const u0 = u | 0, d = LUT[u0] + (LUT[u0 + 1] - LUT[u0]) * (u - u0);
      const i = idx[j], x = i % W, y = (i - x) / W;
      if (core[i]) { const o = i * 4; D[o] = ri; D[o + 1] = gi; D[o + 2] = bi; D[o + 3] = 255; continue; }
      let sx = x + UX[j] * d, sy = y + UY[j] * d;
      if (sx < 0) sx = 0; else if (sx > lim) sx = lim;
      if (sy < 0) sy = 0; else if (sy > limy) sy = limy;
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, q = y0 * W + x0;
      const al = (A[q] * (1 - fx) + A[q + 1] * fx) * (1 - fy) + (A[q + W] * (1 - fx) + A[q + W + 1] * fx) * fy;
      if (al < 1) continue;
      const o = i * 4; D[o] = ri; D[o + 1] = gi; D[o + 2] = bi; D[o + 3] = al;
    }
    g.clearRect(0, 0, W, H); g.putImageData(out, 0, 0);
    return c;
  }


  function keyOf(P, W, H, ink) {
    return [W, H, ink, P.textBody, P.textSize, P.textField, P.textAngle, P.textSpike, P.textDensity, P.textCut, P.textSeed, P.textStyle, P.textWave, P.textDistort, P.textSmooth, P.textSkew, P.textRot, P.textRough, P.textCX, P.textCY, P.textSpread, P.textEllipse, svgVer,
      0, 0].join('|');
  }

  // 'only' = text is the whole picture; 'combo' = the portal runs and the words sit in its mouth (on a plate of paper)
  function active(P) { return P.textMode === 'only' || P.textMode === 'combo'; }
  function hidesPortal(P) { return P.textMode === 'only'; }

  // draw the type layer on top of the WebGL frame (screen-aligned)
  // the ring texture itself (the panel preview, like the reference generator's "Texture vòng tròn")
  function drawTexture(cv, P, phase) {
    const S = cv.width, g = cv.getContext('2d'), img = g.createImageData(S, S), D = img.data;
    const k = S / 800, per = Math.max(2, P.textWave * 800 * k), w = 2 * Math.PI / per, kk = 1 / Math.max(.03, P.textSmooth), rough = (P.textRough ?? .2) * per * .5;
    const cx = (P.textCX ?? .5) * S, cy = (P.textCY ?? .5) * S, a = P.textAngle * Math.PI / 180, nx = Math.sin(a), ny = Math.cos(a);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = x - cx, dy = y - cy, nz = Math.sin(x * .05 / k + Math.sin(y * .037 / k) * 3) * Math.sin(y * .043 / k + Math.cos(x * .029 / k) * 2.5);
      let ph;
      if (P.textField === 'parallel') ph = (dx * nx + dy * ny + rough * nz) * w;
      else if (P.textField === 'radial') ph = Math.atan2(dy, dx) * Math.max(8, Math.round(2 * Math.PI * S * .3 / per));
      else ph = ringPhase(Math.hypot(dx / Math.max(.2, P.textEllipse || 1), dy) + rough * nz, per, P.textSpread || 0, S);
      const v = (Math.tanh(kk * Math.sin(ph - (phase || 0))) * .5 + .5) * 255, o = (y * S + x) * 4;
      D[o] = D[o + 1] = D[o + 2] = v; D[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }

  // draw the type layer on top of the frame; a travelling wave is rebuilt every frame (static field cached)
  function draw(P, t) {
    if (!active(P)) return;
    const ink = (P.wallColors && P.wallColors[0]) || '#ffffff', anim = !!P.textAnim, combo = P.textMode === 'combo';
    const phase = anim ? (t || 0) * (P.textSpeed || 1) * 4 : 0;
    // combo: the block is laid out at the frame centre with its own size, then moved onto the vanishing point
    if (combo) { const z = P.comboSize ?? .42;   // smaller words: the ripple shrinks with them, so the letters stay as clean as in Text mode
      P = Object.assign({}, P, { textSize: z, textCX: .5, textCY: .5, textDistort: (P.textDistort || 0) * z, textWave: Math.max(.006, (P.textWave || .04) * z * 1.4) }); }
    const vx = combo ? (P.vpX || 0) : 0, vy = combo ? (P.vpY || 0) : 0, plate = combo ? (P.comboPlate ?? .3) : 0;
    const key = keyOf(P, width, height, ink) + (anim ? '|' + phase.toFixed(3) : '') + (combo ? `|c${vx}|${vy}|${plate}|${P.bgHex}` : '');
    const dens = pixelDensity(), key2 = key + '|' + dens;
    if (key2 !== cacheKey || !layer) {
      // built at the frame's real pixel size (×2 on retina), also while the wave travels: never upscaled
      layer = build(P, Math.round(width * dens), Math.round(height * dens), ink, phase);
      cacheKey = key2;
      if (!pg || pg.width !== width || pg.height !== height || pg._pixelDensity !== dens) { if (pg) pg.remove(); pg = createGraphics(width, height); pg.pixelDensity(dens); }
      const g = pg.drawingContext; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, layer.width, layer.height);
      const ox = vx * layer.width, oy = vy * layer.height;
      if (plate > 0) {
        // the portal's mouth: a disc of the background colour so the rings pass behind the words
        g.fillStyle = P.bgHex || '#000'; g.beginPath();
        g.arc(layer.width / 2 + ox, layer.height / 2 + oy, plate * Math.min(layer.width, layer.height), 0, Math.PI * 2); g.fill();
      }
      g.drawImage(layer, ox, oy);
    }
    push();
    resetShader();
    ortho(-width / 2, width / 2, -height / 2, height / 2, 1, 4000);
    camera(0, 0, 1000, 0, 0, 0, 0, 1, 0);
    noStroke(); texture(pg); plane(width, height);
    pop();
  }

  return { draw, active, hidesPortal, build, drawTexture, setSvg, clearSvg, hasSvg: () => !!svgImg };
})();
