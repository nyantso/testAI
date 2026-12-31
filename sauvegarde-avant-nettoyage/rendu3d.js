'use strict';

/* =====================================================================
   RENDU 3D (Three.js). Ce fichier ne fait que dessiner : les règles du jeu
   sont dans game.js. Tout est fabriqué par le code : aucune image à charger.

   La route est une bande reconstruite à chaque image, à partir de la caméra.
   Un point du monde est donc repéré par (s, x) :
     s = distance devant la caméra, en mètres, le long de la route
     x = distance au centre de la route, en mètres (+ = droite)
   ===================================================================== */
const Rendu = (() => {
  /* --- Réglages de la caméra et de l'image --- */
  const RECUL_CAMERA = 6.4;         // mètres derrière la voiture
  const HAUTEUR_CAMERA = 2.3;
  const CHAMP = 58;                 // angle de vue
  const VIRAGE = 0.45;              // force visuelle des virages

  const M = 1 / 326;                // unités du jeu -> mètres
  const PAS_SEG = 2, TRANCHES = 500;
  const BORD = 2000 * M;            // demi-largeur de la route en mètres
  const V3 = THREE.Vector3;
  const lisse = (a, b, v) => { v = borne((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

  /* Ambiance de chaque circuit */
  const AMBIANCES = {
    collines: {
      zenith: [54, 100, 160], horizon: [200, 214, 224], nuages: 0.5, brume: 0.0036, exposition: 1,
      soleil: { az: -0.9, el: 0.72, couleur: '#ffe4bd', force: 4.5 }, ambiant: ['#b4d0f2', '#66703f', 0.55],
      sol: 'herbe', terre: [84, 95, 52], relief: 1, monts: ['#5d7550', '#7d8a78', 90], foret: 0.55, touffes: '#7f8b50',
      poussiere: [0.42, 0.34, 0.22], route: 0.88,
    },
    desert: {
      zenith: [58, 118, 178], horizon: [238, 208, 168], nuages: 0.18, brume: 0.0034, exposition: 1,
      soleil: { az: -0.7, el: 0.45, couleur: '#ffd6a0', force: 4.5 }, ambiant: ['#cfd8ee', '#b98a58', 0.52],
      sol: 'sable', terre: [196, 152, 98], relief: 1.1, monts: ['#a5623d', '#c58a5e', 80], foret: 0.12, touffes: '#a89a5c',
      poussiere: [0.72, 0.55, 0.36], route: 0.92,
    },
    neige: {
      zenith: [72, 128, 186], horizon: [216, 228, 238], nuages: 0.6, brume: 0.0046, exposition: 0.86,
      soleil: { az: -1.0, el: 0.5, couleur: '#fff0de', force: 3.3 }, ambiant: ['#bcd4f4', '#b4c2d4', 0.75],
      sol: 'neige', terre: [226, 232, 240], relief: 1.3, monts: ['#66727f', '#f2f6fa', 190], foret: 0.7,
      poussiere: [0.9, 0.93, 0.97], route: 0.7, neige: true,
    },
    miami: {
      zenith: [54, 104, 168], horizon: [200, 216, 226], nuages: 0.5, brume: 0.0034, exposition: 1,
      soleil: { az: -0.9, el: 0.8, couleur: '#ffe6c2', force: 4.5 }, ambiant: ['#bcd6f4', '#a89f8e', 0.6],
      sol: 'beton', terre: [150, 146, 138], relief: 0, monts: ['#8aa3b4', '#93abba', 14], foret: 0,
      poussiere: [0.6, 0.58, 0.54], route: 0.82, urbain: true,
    },
    ville: {
      urbain: true,
      zenith: [5, 8, 20], horizon: [48, 38, 66], nuages: 0.25, brume: 0.0052, exposition: 1.5,
      soleil: { az: -0.8, el: 0.7, couleur: '#8ea6ff', force: 1.3 }, ambiant: ['#9ba1b6', '#6a6466', 2.1],
      sol: 'beton', terre: [74, 76, 82], relief: 0, monts: ['#181a30', '#20203a', 50], foret: 0,
      poussiere: [0.35, 0.35, 0.38], route: 0.42, nuit: true,
    },
  };

  /* La météo modifie l'ambiance du circuit choisi */
  function ambianceMeteo(a) {
    const m = meteo;
    if (m === 'soleil') return a;
    const o = m === 'orage', n = a.nuit, S = a.soleil, [c1, c2, f] = a.ambiant;
    if (a.neige) return { ...a, zenith: o ? [120, 128, 138] : [140, 150, 162], horizon: o ? [158, 166, 175] : [188, 196, 205], nuages: 1, nuage: o ? 150 : 185, brume: o ? .013 : .0085, tempete: o ? 2 : 1, sombre: o,
      soleil: { ...S, force: S.force * (o ? .12 : .3) }, ambiant: [c1, c2, f * (o ? 1.25 : 1.4)] };
    return { ...a, pluie: o ? 1 : .65, eclairs: o, sombre: o || n, etoiles: false, tempete: o ? 1.6 : .6,
      zenith: n ? a.zenith : o ? [38, 43, 52] : [98, 108, 120], horizon: n ? a.horizon.map(v => v * .9) : o ? [88, 94, 103] : [150, 158, 166],
      nuages: 1, nuage: n ? 40 : o ? 74 : 158, brume: a.brume * (o ? 2 : 1.6),
      soleil: { ...S, couleur: n ? S.couleur : '#cfd8e2', force: S.force * (n ? .5 : o ? .1 : .3) },
      ambiant: [n ? c1 : '#b4c0cc', c2, f * (n ? .8 : o ? .95 : 1.35)] };
  }

  let r, toile, scene, cam, L = 1, H = 1, qualite = 1, echelle = 1, amb = AMBIANCES.collines;
  let soleil, ambiant, cielGroupe, cielMat, astre, etoiles, monts, solMat, routeMat, phares;
  let rubans, lots, depart, ligne, neige, flocons, poussieres, pmrem, envActuel;
  let routes, gouttes, miroir, gyro, vPolice = [], eclair = 0, prochainEclair = 4, foudre;
  const nuitU = { value: 0 }, reflU = { value: 0 }, detailU = { value: 1 }; let envVoiture = null, envAFaire = false;
  const solU = { uMoy: { value: new THREE.Color() } }, ventU = { uT: { value: 0 }, uV: { value: 1 } };
  let vJoueur, vRivaux = [], vitrine, extras = [], cumul = [], horloge = 0, capGlisse = 0;
  const voituresCache = new Map(), envCache = new Map();

  /* =================================================================
     A. TEXTURES
     ================================================================= */
  function alea(graine) { return () => (graine = (graine * 16807) % 2147483647) / 2147483647; }

  const TABLE = (() => { const h = alea(99), t = new Float32Array(65536); for (let i = 0; i < 65536; i++) t[i] = h(); return t; })();
  /* Bruit lisse qui se répète tous les "p" carreaux */
  function bruit(x, y, p) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, v = y - yi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const x0 = mod(xi, p), x1 = (x0 + 1) % p, y0 = mod(yi, p) * 257, y1 = (mod(yi, p) + 1) % p * 257;
    return melange(melange(TABLE[(x0 + y0) & 65535], TABLE[(x1 + y0) & 65535], u),
      melange(TABLE[(x0 + y1) & 65535], TABLE[(x1 + y1) & 65535], u), v);
  }
  function fractal(x, y, p, n = 4) {
    let s = 0, a = 0.5;
    for (let i = 0; i < n; i++) { s += a * bruit(x, y, p); x *= 2; y *= 2; p *= 2; a /= 2; }
    return s / (1 - Math.pow(0.5, n));
  }

  function canevas(l, h, dessin) {
    const c = document.createElement('canvas'); c.width = l; c.height = h;
    dessin(c.getContext('2d'), l, h);
    return c;
  }
  function pixels(g, l, h, f) {
    const img = g.createImageData(l, h), d = img.data, o = [0, 0, 0];
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < l; x++, i += 4) {
      f(x, y, o); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  function texture(c, repete = true) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = r.capabilities.getMaxAnisotropy();
    if (repete) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  function textureRoute(depot, taux) {          // depot : couleur de neige ou de sable sur le bitume
    return canevas(1024, 1024, (g, l, h) => {
      const al = alea(5);
      pixels(g, l, h, (x, y, o) => {
        const u = x / l, v = y / h;
        const grain = (al() - 0.5) * 26 + (al() > 0.985 ? 26 : 0);
        const taches = (fractal(u * 6, v * 6, 6) - 0.5) * 26;
        // traces de pneus plus sombres dans chaque file
        const f = (u * 3) % 1, traces = Math.exp(-(((f - 0.27) / 0.09) ** 2)) + Math.exp(-(((f - 0.73) / 0.09) ** 2));
        const c = 82 + grain + taches - traces * 11;
        o[0] = c; o[1] = c + 1; o[2] = c + 4;
        if (depot) {
          const n = fractal(u * 9 + 3, v * 9, 9), bord = lisse(.36, .5, Math.abs(u - .5) + (n - .5) * .22);
          const k = Math.min(.94, bord * .95 + (1 - Math.min(1, traces * 1.15)) * lisse(.46, .72, n) * taux) * (.86 + al() * .14);
          for (let q = 0; q < 3; q++) o[q] = melange(o[q], depot[q], k);
        }
      });
      // fissures réparées au goudron
      g.strokeStyle = 'rgba(34,34,37,.42)'; g.lineWidth = 3;
      for (let k = 0; k < 2; k++) {
        let x = al() * l, y = 100 + al() * 500; g.beginPath(); g.moveTo(x, y);
        for (let i = 0; i < 12; i++) { x += (al() - 0.5) * 34; y += 20 + al() * 10; g.lineTo(x, y); }
        g.stroke();
      }
      // peinture blanche, un peu usée
      const peinture = (x, y, w, hh) => {
        g.fillStyle = 'rgba(232,231,224,.92)'; g.fillRect(x, y, w, hh);
        for (let i = 0; i < w * hh / 26; i++) { g.fillStyle = 'rgba(82,82,86,.5)'; g.fillRect(x + al() * w, y + al() * hh, 1.6, 1.6); }
      };
      peinture(l * 0.018, 0, 13, h); peinture(l * 0.982 - 13, 0, 13, h);
      peinture(l / 3 - 6, 0, 12, h * 0.4); peinture(l * 2 / 3 - 6, 0, 12, h * 0.4);
    });
  }

  function textureRoutePhoto(depot, taux) {
    return canevas(2048, 2048, (g, l, h) => {
      const al = alea(5), a = photos.route.img, q = l / 4;
      for (let y = -1; y < 5; y++) for (let x = -1; x < 5; x++) g.drawImage(a, x * q, y * q, q, q);
      g.globalAlpha = .5; for (let y = -1; y < 5; y++) for (let x = -1; x < 5; x++) g.drawImage(a, x * q + q * .37, y * q + q * .61, q, q);
      g.globalAlpha = .36; for (let y = -1; y < 5; y++) for (let x = -1; x < 5; x++) g.drawImage(a, x * q + q * .71, y * q + q * .23, q, q); g.globalAlpha = 1;
      const voile = (n, f) => canevas(n, n, k => { const im = k.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) f(x / n, y / n, im.data, (y * n + x) * 4); k.putImageData(im, 0, 0); });
      const pneus = u => { const f = (u * 3) % 1; return Math.exp(-(((f - .27) / .09) ** 2)) + Math.exp(-(((f - .73) / .09) ** 2)); };
      g.globalCompositeOperation = 'multiply'; g.imageSmoothingQuality = 'high';
      g.drawImage(voile(512, (u, v, d, i) => { d[i] = d[i + 1] = d[i + 2] = 232 + (fractal(u * 6, v * 6, 6) - .5) * 110 - pneus(u) * 40; d[i + 3] = 255; }), 0, 0, l, h);
      g.globalCompositeOperation = 'source-over';
      const peinture = (x, y, w, hh) => { g.fillStyle = 'rgba(226,225,217,.88)'; g.fillRect(x, y, w, hh); for (let i = 0; i < w * hh / 40; i++) { g.fillStyle = 'rgba(70,70,72,.42)'; g.fillRect(x + al() * w, y + al() * hh, 2 + al() * 2, 2 + al() * 2); } };
      peinture(l * .018, 0, 25, h); peinture(l * .982 - 25, 0, 25, h); peinture(l / 3 - 11, 0, 22, h * .4); peinture(l * 2 / 3 - 11, 0, 22, h * .4);
      if (depot && photos.sol[amb.sol]) {
        const s = photos.sol[amb.sol].img, couche = canevas(l, h, k => {
          for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) k.drawImage(s, x * q, y * q, q, q);
          if (amb.neige) { k.fillStyle = 'rgba(240,245,252,.55)'; k.fillRect(0, 0, l, h); }
          k.globalCompositeOperation = 'destination-in';
          k.drawImage(voile(512, (u, v, d, i) => { const n = fractal(u * 9 + 3, v * 9, 9, 5), b = lisse(.36, .5, Math.abs(u - .5) + (n - .5) * .22); d[i + 3] = 255 * Math.min(.95, b + (1 - Math.min(1, pneus(u) * 1.15)) * lisse(.46, .72, n) * taux); }), 0, 0, l, h);
        });
        g.drawImage(couche, 0, 0);
      }
    });
  }

  function textureSol(type, [R, V, B]) {
    return canevas(512, 512, (g, l, h) => {
      const al = alea(11);
      pixels(g, l, h, (x, y, o) => {
        const u = x / l, v = y / h, n = fractal(u * 5, v * 5, 5) - 0.5;
        let k = 1 + n * 0.45 + (al() - 0.5) * 0.16;
        if (type === 'sable') k = 1 + n * 0.16 + Math.sin((v * 16 + n * 3.2) * Math.PI * 2) * 0.035 + (al() - 0.5) * 0.09;
        if (type === 'neige') k = 1 + n * 0.09 + (al() - 0.5) * 0.03;
        if (type === 'beton') k = 1 + n * 0.3 + (al() - 0.5) * 0.12 - ((x % 128 < 3 || y % 128 < 3) ? 0.3 : 0);
        o[0] = R * k; o[1] = V * k; o[2] = B * k;
      });
      if (type === 'herbe') {
        for (let i = 0; i < 9000; i++) {
          const x = al() * l, y = al() * h, k = 0.55 + al() * 0.95;
          g.strokeStyle = `rgba(${R * k * 1.05 | 0},${V * k | 0},${B * k | 0},.6)`; g.lineWidth = 1.3;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + (al() - 0.5) * 7, y - 4 - al() * 8); g.stroke();
        }
      }
    });
  }

  function textureBordure([a, b]) {      // moitié gauche : vibreur ; moitié droite : gravier
    return canevas(256, 256, (g, l, h) => {
      const al = alea(3);
      g.fillStyle = a; g.fillRect(0, 0, l / 2, h / 2);
      g.fillStyle = b; g.fillRect(0, h / 2, l / 2, h / 2);
      g.fillStyle = '#77736a'; g.fillRect(l / 2, 0, l / 2, h);
      for (let i = 0; i < 5000; i++) {
        const x = al() * l; g.fillStyle = al() < 0.5 ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.12)';
        g.fillRect(x, al() * h, 2, 2);
      }
    });
  }

  function textureCiel(a) {
    const s = a.soleil, sx = Math.sin(s.az) * Math.cos(s.el), sy = Math.sin(s.el), sz = -Math.cos(s.az) * Math.cos(s.el);
    return canevas(1400, 700, (g, l, h) => pixels(g, l, h, (px, py, o) => {
      const e = (0.5 - (py + 0.5) / h) * Math.PI, an = ((px + 0.5) / l - 0.5) * Math.PI * 2;
      const dx = Math.cos(an) * Math.cos(e), dy = Math.sin(e), dz = Math.sin(an) * Math.cos(e);
      const t = Math.pow(borne(dy, 0, 1), 0.52);
      const versSoleil = Math.max(0, dx * sx + dy * sy + dz * sz);
      const halo = a.nuit ? Math.pow(versSoleil, 60) * 40 : (Math.pow(versSoleil, 7) * 42 + Math.pow(versSoleil, 90) * 110) * (a.nuage ? .2 : 1);
      let c = 0;
      if (dy > 0.015 && a.nuages) {
        const q = 1.5 / (dy + 0.16);
        c = lisse(1 - a.nuages * 0.88, 1 - a.nuages * 0.88 + 0.26, fractal(dx * q + 40, dz * q + 40, 512, 6) * 1.18) * lisse(0.015, 0.16, dy);
      }
      let relief = 0;                       // côté du nuage à l'ombre
      if (c > .02 && !a.nuage && !a.nuit) { const q = 1.5 / (dy + 0.16); relief = borne((fractal((dx + sx * .09) * q + 40, (dz + sz * .09) * q + 40, 512, 4) * 1.18 - (1 - a.nuages * 0.88)) * 2.1, 0, 1); }
      const ombre = c * (a.nuit ? 0.12 : 0.93);
      for (let k = 0; k < 3; k++) {
        const base = melange(a.horizon[k], a.zenith[k], t) + halo * [1, 0.93, 0.78][k];
        o[k] = dy < 0 ? a.horizon[k] : melange(base, a.nuage ? a.nuage * (.72 + (1 - c) * .5 + fractal(dx * 3 / (dy + .2) + 9, dz * 3 / (dy + .2) + 9, 512, 3) * .35) + halo * .1 : a.nuit ? a.horizon[k] * 1.3 : 252 - relief * [74, 64, 50][k] + halo * 0.3, ombre);
      }
    }));
  }

  /* Arbres : peints feuille par feuille, puis plaqués sur 3 plans croisés */
  const peindreFeuillu = (graine, [R, V, B], tronc, etroit) => (g, l, h) => {
    const al = alea(graine);
    if (etroit) { g.translate(256, 0); g.scale(etroit, 1); g.translate(-256, 0); }
    g.strokeStyle = tronc; g.lineCap = 'round';
    g.lineWidth = 26; g.beginPath(); g.moveTo(256, 512); g.quadraticCurveTo(250, 400, 258, 300); g.stroke();
    for (const [x, y] of [[130, 230], [380, 220], [200, 150], [320, 140], [256, 110]]) {
      g.lineWidth = 10; g.beginPath(); g.moveTo(256, 370); g.quadraticCurveTo(256, 300, x, y); g.stroke();
    }
    const amas = [];
    for (let i = 0; i < 46; i++) {
      const a = al() * 6.28, d = Math.sqrt(al());
      amas.push([256 + Math.cos(a) * d * 178, 205 + Math.sin(a) * d * 148, 40 + al() * 30]);
    }
    amas.sort((p, q) => q[1] - p[1]);
    for (const [cx, cy, ray] of amas) for (let i = 0; i < 210; i++) {
      const a = al() * 6.28, d = Math.sqrt(al()) * ray, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.85;
      const k = borne(0.52 + (cy + ray - y) / (ray * 2) * 0.75 - (y - 60) / 900 + (al() - 0.5) * 0.35, 0.25, 1.5);
      g.fillStyle = `rgb(${R * k * (.9 + al() * .2) | 0},${V * k | 0},${B * k | 0})`;
      g.beginPath(); g.ellipse(x, y, 2.6 + al() * 3.6, 1.8 + al() * 2.2, al() * 3, 0, 6.3); g.fill();
    }
  };
  const peindreSapin = enneige => (g, l, h) => {
    const al = alea(8);
    g.fillStyle = '#4a382b'; g.fillRect(246, 60, 20, h - 60);
    for (let y = h - 70; y > 8; y -= 5) {
      const larg = (y / h) * 232 * (0.8 + al() * 0.3);
      for (const cote of [-1, 1]) for (let b = 0; b < 2; b++) {
        const w = larg * (0.45 + al() * 0.6), chute = w * (0.28 + al() * 0.16), n = Math.ceil(w / 4);
        for (let i = 0; i < n; i++) {
          const t = i / n, x = 256 + cote * w * t, yy = y + chute * t * t + al() * 4, k = 0.45 + t * 0.55 + (al() - 0.5) * 0.3;
          const blanc = enneige && al() < 0.42 + t * 0.25;
          g.strokeStyle = blanc ? `rgb(${215 * (0.85 + k * 0.2) | 0},${225 * (0.85 + k * 0.2) | 0},238)` : `rgb(${46 * k + 8 | 0},${78 * k + 10 | 0},${46 * k + 8 | 0})`;
          g.lineWidth = 2.4;
          g.beginPath(); g.moveTo(x, yy); g.lineTo(x + cote * (4 + al() * 9), yy + 5 + al() * 11); g.stroke();
        }
      }
    }
  };
  function peindreBuisson(g, l, h) {
    const al = alea(31);
    for (let i = 0; i < 6500; i++) {
      const a = al() * Math.PI, d = Math.sqrt(al()), x = 256 + Math.cos(a) * d * 240, y = h - Math.sin(a) * d * (h - 25);
      const k = 0.4 + (h - y) / h * 0.7 + (al() - 0.5) * 0.3;
      g.fillStyle = `rgb(${86 * k | 0},${112 * k | 0},${48 * k | 0})`;
      g.beginPath(); g.ellipse(x, y, 5, 3, al() * 3, 0, 6.3); g.fill();
    }
  }
  function peindreTouffe(g, l, h) {
    const al = alea(17);
    for (let i = 0; i < 120; i++) {
      const x = 20 + al() * (l - 40), k = 150 + al() * 105 | 0;
      g.strokeStyle = `rgb(${k},${k},${k})`; g.lineWidth = (2 + al() * 2) * l / 150;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x, h * 0.5, x + (al() - 0.5) * 90, h * Math.min(.92, .05 + al() * .45 + .5 * Math.pow(Math.abs(x / l - .5) * 2, 2))); g.stroke();
    }
  }
  function peindreFleurs(g, l, h) {
    peindreTouffe(g, l, h);
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(96,128,48,.9)'; g.fillRect(0, 0, l, h); g.globalCompositeOperation = 'source-over';
    const al = alea(6), c = ['#f4f1e4', '#f0c93a', '#d8483f', '#8f6bd0'];
    for (let i = 0; i < 26; i++) { g.fillStyle = c[i % 4]; g.beginPath(); g.arc(14 + al() * (l - 28), 14 + al() * h * .55, 4.5, 0, 7); g.fill(); }
  }
  function geoMesa() {                      // butte rocheuse en couches, 1 m de large et de haut
    const N = 110, K = 44, p = [], c = [], idx = [], t = new THREE.Color();
    for (let k = 0; k <= K; k++) for (let i = 0; i <= N; i++) {
      const a = i / N * 6.28318, y = k / K, u = Math.cos(a), v = Math.sin(a);
      const talus = y < .38 ? 1.55 - y * 1.5 : 1, bandes = 1 + .05 * Math.sin(y * 38) + .22 * (fractal(u * 3 + 20, v * 3 + 20 + y * .6, 512, 4) - .5) * 2;
      const ray = k === K ? 0 : .42 * talus * bandes * (.75 + .5 * bruit(u * 1.4 + 9, v * 1.4 + 9, 512));
      p.push(u * ray, Math.min(y, .985) + (k > K - 2 ? .02 * bruit(u * 5 + 9, v * 5 + 9, 512) : 0), v * ray);
      t.set('#a5562f').lerp(new THREE.Color('#d9a06b'), .5 + .5 * Math.sin(y * 30 + bruit(u * 2 + 5, v * 2 + 5, 512) * 2)).multiplyScalar(.75 + .4 * bruit(u * 9 + 20, y * 14, 512)); c.push(t.r, t.g, t.b);
      if (k < K && i < N) { const o = k * (N + 1) + i; idx.push(o, o + N + 1, o + 1, o + 1, o + N + 1, o + N + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.computeVertexNormals(); return g;
  }
  function peindrePanneau(sens) {
    return g => {
      g.fillStyle = '#8b9097'; g.fillRect(40, 90, 10, 100); g.fillRect(150, 90, 10, 100);
      g.fillStyle = '#ecebe6'; g.fillRect(0, 0, 200, 110);
      g.fillStyle = '#b3211b'; g.fillRect(6, 6, 188, 98);
      g.translate(100, 55); g.scale(sens, 1); g.fillStyle = '#f5f4ef';
      for (const x of [-56, 6]) {
        g.beginPath(); g.moveTo(x, -36); g.lineTo(x + 22, -36); g.lineTo(x + 50, 0); g.lineTo(x + 22, 36); g.lineTo(x, 36); g.lineTo(x + 28, 0); g.fill();
      }
    };
  }
  function facade(graine, mur) {           // renvoie [mur, fenêtres allumées]
    const al = alea(graine), fen = [];
    for (let y = 0; y < 24; y++) {
      const etage = al() < 0.18;
      for (let x = 0; x < 8; x++) fen.push([x, y, etage || al() < 0.3, al()]);
    }
    const dessin = lumiere => canevas(256, 768, (g, l, h) => {
      g.fillStyle = lumiere ? '#000' : mur; g.fillRect(0, 0, l, h);
      if (!lumiere) for (let i = 0; i < 2500; i++) { g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(al() * l, al() * h, 3, 3); }
      for (const [x, y, on, t] of fen) {
        g.fillStyle = lumiere ? (on ? (t < 0.75 ? `rgb(255,${190 + t * 40 | 0},${110 + t * 60 | 0})` : '#bcd4ff') : '#000') : '#12161f';
        if (lumiere && on) g.globalAlpha = 0.35 + t * 0.65;
        g.fillRect(6 + x * 32, 7 + y * 32, 21, 18);
        g.globalAlpha = 1;
      }
    });
    return [dessin(false), dessin(true)];
  }
  function peindreHalo(g, l, h) {
    const d = g.createRadialGradient(l / 2, h / 2, 0, l / 2, h / 2, l / 2);
    d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.35, 'rgba(255,255,255,.42)'); d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d; g.fillRect(0, 0, l, h);
  }

  /* =================================================================
     A bis. RESSOURCES : ciels et textures photo, voiture modélisée
     Chargées à la demande. Le jeu reste jouable sans elles (version dessinée).
     ================================================================= */
  const packs = new Map(), photos = { route: null, sol: {}, ciel: {}, voitures: {} }, echecs = new Set();
  function charger(nom) {
    if (!packs.has(nom)) packs.set(nom, new Promise((ok, non) => {
      const s = document.createElement('script'); s.src = 'ressources/' + nom + '.js';
      s.onload = () => { const p = window.PACK[nom]; delete window.PACK[nom]; ok(p); }; s.onerror = () => non(new Error('ressource absente : ' + nom));
      document.head.append(s);
    }));
    return packs.get(nom);
  }
  function octets(b64) { const t = atob(b64), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o.buffer; }
  async function photo(b64) { const i = new Image(); i.src = 'data:image/jpeg;base64,' + b64; await i.decode(); return i; }
  function texturePhoto(img, couleur, rx, ry = rx) {
    const t = new THREE.Texture(img); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = r.capabilities.getMaxAnisotropy();
    t.colorSpace = couleur ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
  }
  function couleurMoyenne(img) {
    const d = canevas(16, 16, g => g.drawImage(img, 0, 0, 16, 16)).getContext('2d').getImageData(0, 0, 16, 16).data, s = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k] / 256;
    return s;
  }
  async function chargerSol(nom) { const p = await charger('sol-' + nom), [a, b, c] = await Promise.all([photo(p.diff), photo(p.nor), photo(p.rough)]); photos.sol[nom] = { img: a, diff: texturePhoto(a, true, 2), nor: texturePhoto(b, false, 2), rough: texturePhoto(c, false, 2), moy: couleurMoyenne(a) }; }
  async function chargerRoute() { const p = await charger('route'), [a, b] = await Promise.all([photo(p.diff), photo(p.nor)]); photos.route = { img: a, nor: texturePhoto(b, false, 4) }; }

  /* Ciel photographié en haute luminosité : donne aussi la position du soleil et la couleur de l'horizon */
  async function chargerCiel(nom) {
    const lecteur = new THREE.RGBELoader(); lecteur.setDataType(THREE.FloatType);
    const { data: d, width: W, height: H0 } = lecteur.parse(octets(await charger('ciel-' + nom)));
    const hz = [0, 0, 0]; let n = 0, max = 0, im = 0;
    for (let y = 0; y < H0 / 2; y++) for (let x = 0; x < W; x += 2) {
      const k = (y * W + x) * 4, l = d[k] + d[k + 1] + d[k + 2]; if (l > max) { max = l; im = y * W + x; }
      if (y > H0 * .455 && y < H0 * .49) { for (let q = 0; q < 3; q++) hz[q] += Math.min(d[k + q], 4); n++; }
    }
    for (let q = 0; q < 3; q++) hz[q] /= n;
    const f = 3 / (hz[0] + hz[1] + hz[2]), HF = THREE.DataUtils.toHalfFloat;       // horizon ramené à une luminosité de 1
    const fabriquer = (w, h, plafond) => {
      const o = new Uint16Array(w * h * 4), pas = W / w, un = HF(1);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = ((h - 1 - y) * w + x) * 4;
        for (let q = 0; q < 3; q++) { let s = 0; for (let b = 0; b < pas; b++) for (let a = 0; a < pas; a++) s += Math.min(d[((y * pas + b) * W + x * pas + a) * 4 + q] * f, plafond); o[i + q] = HF(s / (pas * pas)); }
        o[i + 3] = un;
      }
      const t = new THREE.DataTexture(o, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true; return t;
    };
    const u = (im % W) / W, v = Math.floor(im / W) / H0, a = (u - .5) * Math.PI * 2;
    photos.ciel[nom] = { dome: fabriquer(W, H0, 45), petit: fabriquer(W / 4, H0 / 4, 7), horizon: hz.map(x => x * f), az: Math.atan2(Math.cos(a), -Math.sin(a)), el: Math.max(.2, (.5 - v) * Math.PI) };
  }

  /* Quel ciel pour quel circuit ? [nom, luminosité] */
  function cielPhoto() {
    if (circuit.id === 'ville') return null;
    if (meteo !== 'soleil') return ['couvert', amb.neige ? (meteo === 'orage' ? .34 : .5) : meteo === 'orage' ? .13 : .36];
    return { miami: ['nuageux', .64], collines: ['nuageux', .62], desert: ['degage', .6], neige: ['hiver', .6] }[circuit.id] || ['nuageux', .62];
  }
  let enChargement = 0;
  function demanderRessources() {
    const c = cielPhoto(), taches = [];
    const ajouter = (cle, la, f) => { if (la || echecs.has(cle)) return; echecs.add(cle); taches.push(f().catch(e => console.warn(e.message))); };
    ajouter('route', photos.route, chargerRoute);
    if (amb.urbain) ajouter('miami', photos.miami, chargerMiami);
    ajouter('sol' + amb.sol, photos.sol[amb.sol], () => chargerSol(amb.sol));
    if (c) ajouter('ciel' + c[0], photos.ciel[c[0]], () => chargerCiel(c[0]));
    for (const n of ['fleche', ...Object.keys(VRAIES)]) ajouter(n, photos.voitures[n], () => n === 'fleche' ? chargerFleche() : chargerVoiture(n));
    if (!taches.length) return;
    enChargement++; signaler();
    Promise.all(taches).then(() => { voituresCache.clear(); for (const v of [...vRivaux, ...vPolice]) scene.remove(v.g); vRivaux.length = vPolice.length = 0; if (choixActuel) choisir(...choixActuel); changerCircuit(); }).finally(() => { enChargement--; signaler(); });
  }
  let demarre = false;
  const signaler = () => { const b = $('b-jouer'); b.disabled = !demarre || enChargement > 0; b.textContent = b.disabled ? 'Chargement…' : 'Démarrer'; };

  /* =================================================================
     B. GÉOMÉTRIE
     ================================================================= */
  /* Arbres en volume : des dizaines de petites branches autour d'un tronc.
     Taille 1 x 1 m, l'image contient les feuilles (gauche) et l'écorce (droite). */
  function geoArbre(sapin, graine, { lobes = 9, large = .3, bas = .36, sommet = .97, tronc = .03, amas = 300, feuilles = .085 } = {}) {
    const al = alea(graine), p = [], n = [], u = [], c = [];
    const quad = (P, N, uv, o) => { for (const k of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) { p.push(...P[k]); n.push(...N); u.push(...uv[k]); c.push(o[k], o[k], o[k]); } };
    const feuille = [[.01, .01], [.74, .01], [.74, .99], [.01, .99]], ecorce = [[.8, 0], [.98, 0], [.98, 1], [.8, 1]];
    // branche ou tronc : un tube de A à B, qui s'affine
    const tube = (A, B, ra, rb, cotes, o) => {
      const axe = B.clone().sub(A).normalize(), U = new V3(axe.y > .9 ? 1 : 0, axe.y > .9 ? 0 : 1, 0).cross(axe).normalize(), W = new V3().crossVectors(axe, U);
      const pt = (C, a, ray) => [0, 1, 2].map(k => C.getComponent(k) + (U.getComponent(k) * Math.cos(a) + W.getComponent(k) * Math.sin(a)) * ray);
      for (let i = 0; i < cotes; i++) {
        const a = i / cotes * 6.2832, b = (i + 1) / cotes * 6.2832, m = (a + b) / 2;
        quad([pt(A, a, ra), pt(A, b, ra), pt(B, b, rb), pt(B, a, rb)], [0, 1, 2].map(k => U.getComponent(k) * Math.cos(m) + W.getComponent(k) * Math.sin(m)), ecorce, [o, o, o, o]);
      }
    };
    if (sapin) {
      tube(new V3(0, 0, 0), new V3(0, .96, 0), .02, .003, 7, .6);
      const etages = 27;
      for (let k = 0; k < etages; k++) {
        const y = .07 + Math.pow(k / etages, .93) * .9, ray = (.45 * Math.pow(1 - y, .85) + .025) * (.82 + al() * .32), nb = k < 10 ? 10 : k < 19 ? 8 : 5, dec = al() * 6;
        for (let i = 0; i < nb; i++) {
          const a = dec + i / nb * 6.2832 + al() * .5, ca = Math.cos(a), sa = Math.sin(a), l = Math.min(.49, ray * (.72 + al() * .5)), w = l * .27 + .016, chute = l * (.2 + al() * .2), t = .85 + al() * .25, yy = y + (al() - .5) * .025;
          // deux morceaux : la branche retombe, puis sa pointe se redresse
          for (const [rx, ry] of [[1, .12], [.3, .7]]) {
            const dx = -sa * w * rx, dz = ca * w * rx, dy = w * ry * .6;
            const bord = (q, cote) => [ca * l * q + dx * cote, yy - chute * (1.9 * q - q * q) + dy * cote, sa * l * q + dz * cote], uu = q => .01 + .73 * q;
            for (const [q0, q1] of [[0, .5], [.5, 1]]) quad([bord(q0, -1), bord(q1, -1), bord(q1, 1), bord(q0, 1)], [ca * .6, .72, sa * .6],
              [[uu(q0), .01], [uu(q1), .01], [uu(q1), .99], [uu(q0), .99]], [.34 + q0 * .66, .34 + q1 * .66, .34 + q1 * .66, .34 + q0 * .66].map(v => v * t));
          }
        }
      }
    } else {
      // plusieurs boules de feuillage inégales, chacune portée par une vraie branche
      const milieu = (bas + sommet) / 2, demi = (sommet - bas) / 2, boules = [], haut = bas + demi * .7;
      for (let i = 0; i < lobes; i++) {
        const v = i / (lobes - 1), a = i * 2.39996 + al() * .7, ray = large * (.42 + al() * .2) * (1 - v * .22), e = (large - ray * .5) * Math.sqrt(Math.max(0, 1 - Math.pow(v * 1.75 - .72, 2))) * (.7 + al() * .4);
        boules.push([new V3(Math.cos(a) * e, bas + ray * .6 + v * (sommet - bas - ray * 1.45), Math.sin(a) * e), ray]);
      }
      tube(new V3(0, 0, 0), new V3(0, haut, 0), tronc, tronc * .45, 8, .7);
      for (const [C] of boules) tube(new V3(0, melange(bas * .75, haut, al() * .7), 0), C, tronc * .42, tronc * .1, 4, .55);
      for (let k = 0; k < amas; k++) {
        const [B, ray] = boules[k % lobes], t = al() * 6.2832, v = al() * 1.85 - .85, q = Math.sqrt(1 - v * v), d = .55 + .45 * Math.sqrt(al()), s = feuilles * (.75 + al() * .5);
        const N = new V3(Math.cos(t) * q, v, Math.sin(t) * q), C = B.clone().addScaledVector(N, ray * d); C.y = Math.min(C.y, sommet);
        const X = new V3(C.x / large, (C.y - milieu) / demi, C.z / large), A = new V3(al() - .5, al() - .5, al() - .5).normalize();
        const E = N.clone().lerp(A, .7).normalize(), F = new V3().crossVectors(E, A).normalize().multiplyScalar(s), H2 = new V3().crossVectors(E, F).normalize().multiplyScalar(s);
        const o = borne(.12 + d * .32 + Math.min(1, X.length()) * .4 + v * .2, .22, 1.08) * (.88 + al() * .24), M2 = N.multiplyScalar(.65).add(X.multiplyScalar(.35));
        quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [borne(C.x + F.x * x + H2.x * y, -.5, .5), C.y + F.y * x + H2.y * y, borne(C.z + F.z * x + H2.z * y, -.5, .5)]), [M2.x, M2.y * .8 + .35, M2.z], feuille, [o, o, o, o]);
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [nom, t, k] of [['position', p, 3], ['normal', n, 3], ['uv', u, 2], ['color', c, 3]]) g.setAttribute(nom, new THREE.Float32BufferAttribute(t, k));
    return g;
  }
  const peindreBranche = (sapin, [R, V, B], ecorce, neigeux) => (g, l, h) => {
    g.scale(l / 512, h / 384); l = 512; h = 384;
    const al = alea(19), W = l * .75;
    g.fillStyle = ecorce; g.fillRect(l * .77, 0, l * .23, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = al() < .5 ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.1)'; g.fillRect(l * .77 + al() * l * .23, al() * h, 2 + al() * 3, 8 + al() * 26); }
    g.lineCap = 'round'; g.strokeStyle = '#4b3a2a';
    if (sapin) {
      g.lineWidth = 7; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(W * .96, h / 2); g.stroke();
      for (let i = 0; i < 26; i++) for (const s of [-1, 1]) {
        const x = i / 26 * W * .93, long = h * .46 * Math.pow(1 - i / 30, .7) * (.75 + al() * .4), ex = x + long * .62, ey = h / 2 + s * long;
        for (let k = 0; k < 46; k++) {
          const t = k / 46, px = x + (ex - x) * t, py = h / 2 + (ey - h / 2) * t, f = .55 + t * .5 + (al() - .5) * .35, bl = neigeux && al() < .3 + t * .5;
          g.strokeStyle = bl ? `rgb(${232 * (.84 + f * .16) | 0},${240 * (.84 + f * .16) | 0},250)` : `rgb(${R * f | 0},${V * f | 0},${B * f | 0})`; g.lineWidth = 2.6;
          for (const q of [-1, 1]) { g.beginPath(); g.moveTo(px, py); g.lineTo(px + 9 + al() * 8, py + q * (6 + al() * 9)); g.stroke(); }
        }
      }
    } else {
      for (let i = 0; i < 9; i++) { g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2, h / 2); g.lineTo(W / 2 + Math.cos(i * .7) * W * .36, h / 2 + Math.sin(i * .7) * h * .36); g.stroke(); }
      for (let i = 0; i < 620; i++) {
        const a = al() * 6.2832, d = Math.sqrt(al()), x = W / 2 + Math.cos(a) * d * W * .43, y = h / 2 + Math.sin(a) * d * h * .43, f = .62 + al() * .75, t = 7 + al() * 8;
        g.fillStyle = `rgb(${R * f | 0},${V * f | 0},${B * f | 0})`; g.save(); g.translate(x, y); g.rotate(al() * 6.3);
        g.beginPath(); g.moveTo(-t, 0); g.quadraticCurveTo(0, -t * .62, t, 0); g.quadraticCurveTo(0, t * .62, -t, 0); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-t, 0); g.lineTo(t, 0); g.stroke(); g.restore();
      }
    }
  };

  /* Grain, fissures et strates ajoutés par la carte graphique (qualités Élevée et Ultra).
     ech : finesse du motif par mètre ; relief : profondeur en mètres ; strates : couches par mètre ;
     etire : motif allongé en hauteur ; contraste : force des taches ; brume : part de la brume gardée */
  const finU = { value: 1 };
  function detailler(mat, { ech = 1, relief = .05, strates = 0, etire = 1, contraste = 1, brume = 1 }) {
    const f = x => Number(x).toFixed(5);
    mat.customProgramCacheKey = () => 'detail' + [ech, relief, strates, etire, contraste, brume].join('_');
    mat.onBeforeCompile = sh => {
      sh.uniforms.uFin = finU;
      // la roche à l'ombre reçoit toujours un peu de lumière du ciel
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = max(outgoingLight, diffuseColor.rgb * (ambientLightColor + hemisphereLights[0].skyColor) * .3);\n#include <opaque_fragment>');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vG = position;
          #ifdef USE_INSTANCING
          vG *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          #endif`)
        .replace('#include <fog_vertex>', `#include <fog_vertex>
          #ifdef USE_FOG
          vFogDepth *= ${f(brume)};
          #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vG; uniform float uFin;
          float hd(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float nd(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
            return mix(mix(mix(hd(i), hd(i + vec3(1,0,0)), f.x), mix(hd(i + vec3(0,1,0)), hd(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(hd(i + vec3(0,0,1)), hd(i + vec3(1,0,1)), f.x), mix(hd(i + vec3(0,1,1)), hd(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float hG = 0.;
          if (uFin > 0.) {
            vec3 q = vG * vec3(1., ${f(1 / etire)}, 1.) * ${f(ech)}; float pix = max(length(dFdx(q)), length(dFdy(q)));
            float a = .5, s = 0., n1 = nd(q);                                  // un motif plus fin qu'un pixel est retiré : pas de scintillement
            for (int i = 0; i < 5; i++) { float v = 1. - smoothstep(.25, .8, pix); s += a * (i == 0 ? n1 : mix(.5, nd(q), v)); q = q * 2.07 + 3.1; pix *= 2.07; a *= .5; }
            float fente = 1. - smoothstep(0., .09, abs(s - .5));
            float couche = ${strates ? `sin((vG.y + (n1 - .5) * ${f(1.2 / strates)}) * ${f(strates * 6.2832)}) * .5 + .5` : '.5'};
            hG = (s + couche * ${strates ? '.35' : '0.'} - fente * .12) * ${f(relief)};
            diffuseColor.rgb *= mix(1., (.5 + s) * (1. - fente * .28) * (.86 + couche * .28), ${f(contraste)});
          }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (uFin > 0.) { vec3 X = dFdx(-vViewPosition), Y = dFdy(-vViewPosition), A = cross(Y, normal), B = cross(normal, X); float D = dot(X, A);
            normal = normalize(abs(D) * normal - sign(D) * (dFdx(hG) * A + dFdy(hG) * B) + normal * 1e-9); }`);
    };
    return mat;
  }

  class Tas {                               // rassemble des triangles en une seule géométrie
    constructor() { this.p = []; this.n = []; this.u = []; }
    ajouter(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
      const a = g.attributes;
      for (const v of a.position.array) this.p.push(v);
      for (const v of a.normal.array) this.n.push(v);
      for (const v of a.uv.array) this.u.push(v);
      return this;
    }
    boite(l, h, p, x, y, z, rx, ry, rz) { return this.ajouter(new THREE.BoxGeometry(l, h, p), x, y, z, rx, ry, rz); }
    fin() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
      return g;
    }
  }

  function plansCroises(n) {                // 1 m x 1 m, base au sol, lumière comme le sol
    const p = [], no = [], u = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI, c = Math.cos(a) / 2, s = Math.sin(a) / 2;
      const q = [[-c, 0, -s, 0, 0], [c, 0, s, 1, 0], [c, 1, s, 1, 1], [-c, 1, -s, 0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) { const v = q[k]; p.push(v[0], v[1], v[2]); u.push(v[3], v[4]); no.push(v[0] * 0.7, 0.8, v[2] * 0.7); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(no, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    return g;
  }

  /* Bande de terrain : "cols" colonnes en travers, TRANCHES lignes en longueur */
  class Ruban {
    constructor(cols, mat, couleurs) {
      const n = this.n = cols.length, nb = n * TRANCHES;
      this.cols = cols;
      this.pos = new Float32Array(nb * 3); this.nor = new Float32Array(nb * 3); this.uv = new Float32Array(nb * 2);
      const g = this.geo = new THREE.BufferGeometry(), idx = [];
      for (const [nom, tab, t] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2]])
        g.setAttribute(nom, new THREE.BufferAttribute(tab, t).setUsage(THREE.DynamicDrawUsage));
      if (couleurs) g.setAttribute('color', new THREE.BufferAttribute(this.col = new Float32Array(nb * 3), 3).setUsage(THREE.DynamicDrawUsage));
      for (let k = 0; k < TRANCHES - 1; k++) for (let j = 0; j < n - 1; j++) {
        const a = k * n + j; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
      g.setIndex(idx);
      this.mesh = new THREE.Mesh(g, mat);
      this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
      scene.add(this.mesh);
    }
    fin() {
      const { pos: p, nor: o, n } = this;
      for (let k = 0; k < TRANCHES; k++) for (let j = 0; j < n; j++) {
        const i = (k * n + j) * 3;
        const g = j ? i - 3 : i, d = j < n - 1 ? i + 3 : i, a = k ? i - n * 3 : i, b = k < TRANCHES - 1 ? i + n * 3 : i;
        const ux = p[d] - p[g], uy = p[d + 1] - p[g + 1], uz = p[d + 2] - p[g + 2];
        const vx = p[b] - p[a], vy = p[b + 1] - p[a + 1], vz = p[b + 2] - p[a + 2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
        o[i] = x / l; o[i + 1] = y / l; o[i + 2] = z / l;
      }
      for (const a of Object.values(this.geo.attributes)) a.needsUpdate = true;
    }
  }

  /* Beaucoup de copies d'un même objet, dessinées en une fois */
  class Lot {
    constructor(geo, mat, max, ombre = true) {
      this.m = new THREE.InstancedMesh(geo, mat, max);
      this.m.frustumCulled = false; this.m.castShadow = ombre; this.m.count = 0; this.max = max; this.n = 0;
      scene.add(this.m);
    }
    mettre(p, angle, sx, sy, sz) {
      if (this.n >= this.max) return;
      const t = this.m.instanceMatrix.array, i = this.n++ * 16, c = Math.cos(angle), s = Math.sin(angle);
      t[i] = c * sx; t[i + 1] = 0; t[i + 2] = -s * sx; t[i + 3] = 0;
      t[i + 4] = 0; t[i + 5] = sy; t[i + 6] = 0; t[i + 7] = 0;
      t[i + 8] = s * sz; t[i + 9] = 0; t[i + 10] = c * sz; t[i + 11] = 0;
      t[i + 12] = p.x; t[i + 13] = p.y; t[i + 14] = p.z; t[i + 15] = 1;
    }
    fin() { this.m.count = this.n; this.m.visible = this.n > 0; this.m.instanceMatrix.needsUpdate = true; this.n = 0; }
  }

  /* =================================================================
     C. VOITURES
     Chaque coque relie des coupes [z, demi-largeur, bas, haut] (en mètres,
     z négatif = avant). Sur une coupe, un point est repéré par (px, py) sur
     un carré : px = ±1 côtés, py = 1 dessus, py = -1 dessous.
     ================================================================= */
  const MODELES = [
    { // Comète : coupé sportif
      coque: [[-2.16, .66, .32, .52], [-2.04, .83, .22, .62], [-1.6, .90, .17, .78], [-.8, .91, .16, .84], [.2, .91, .16, .87], [1.1, .93, .17, .93], [1.75, .92, .24, .96], [2.06, .87, .36, .95], [2.14, .81, .44, .89]],
      cabine: [[-1.02, .70, .66, .78], [-.35, .70, .7, 1.10], [.1, .68, .7, 1.23], [.65, .65, .7, 1.23], [1.2, .61, .7, 1.11], [1.9, .55, .7, .93]],
      toit: [-.02, .74], montant: .92, porte: [-.62, .46], roue: .34, essieux: [-1.34, 1.3], becquet: [1.0, 2.0, 1.5, 0], feux: .77, style: 'bandeau', rayons: 'double', jante: '#c3c7ce',
    },
    { // Flèche : supercar très basse
      coque: [[-2.27, .70, .24, .38], [-2.1, .88, .15, .48], [-1.6, .95, .12, .75], [-.8, .94, .12, .81], [.2, .94, .12, .83], [1.1, .98, .13, .91], [1.8, .97, .22, .92], [2.12, .92, .36, .89], [2.2, .86, .44, .82]],
      cabine: [[-1.3, .66, .62, .74], [-.6, .68, .62, .95], [-.1, .66, .6, 1.07], [.4, .62, .6, 1.08], [1.0, .56, .6, 1.0], [1.95, .46, .6, .86]],
      toit: [-.14, .45], montant: .5, porte: [-.8, .3], roue: .35, essieux: [-1.4, 1.36], becquet: [1.24, 2.05, 1.76, .34], feux: .72, style: 'ronds', rayons: 'fins', jante: '#33363c',
    },
    { // Puma : petite compacte
      coque: [[-1.9, .68, .32, .58], [-1.78, .81, .22, .70], [-1.35, .87, .18, .82], [-.7, .87, .17, .91], [.2, .87, .17, .94], [1.0, .88, .18, .97], [1.6, .87, .26, .98], [1.84, .83, .36, .96], [1.9, .78, .44, .90]],
      cabine: [[-1.02, .71, .78, .88], [-.45, .71, .8, 1.24], [.0, .70, .8, 1.42], [.7, .69, .8, 1.45], [1.35, .67, .8, 1.37], [1.78, .64, .8, .98]],
      toit: [-.1, 1.3], montant: 1.14, porte: [-.62, .5], roue: .32, essieux: [-1.22, 1.2], becquet: [1.41, 1.45, 1.22, 0], feux: .80, style: 'verticaux', rayons: 'larges', jante: '#c3c7ce', essuie: true,
    },
    { // Titan : 4x4
      coque: [[-2.18, .78, .48, .90], [-2.06, .90, .40, 1.02], [-1.6, .95, .36, 1.11], [-.8, .95, .34, 1.17], [.2, .95, .34, 1.19], [1.2, .96, .35, 1.2], [1.85, .95, .44, 1.2], [2.08, .92, .54, 1.18], [2.14, .87, .62, 1.12]],
      cabine: [[-1.02, .80, 1.0, 1.14], [-.55, .80, 1.05, 1.56], [-.2, .79, 1.05, 1.74], [.8, .78, 1.05, 1.77], [1.75, .76, 1.05, 1.73], [2.04, .74, 1.05, 1.2]],
      toit: [-.28, 1.74], montant: 1.5, porte: [-.6, .5], porte2: 1.28, roue: .42, essieux: [-1.36, 1.32], becquet: [1.76, 1.9, 1.36, 0], feux: 1.0, style: 'blocs', rayons: 'epais', jante: '#8d9198', barres: true, essuie: true, garde: true,
    },
  ];

  function interpoler(coupes, z) {          // coupe intermédiaire, sans cassure
    const n = coupes.length; let i = 0;
    while (i < n - 2 && z > coupes[i + 1][0]) i++;
    const a = coupes[i], b = coupes[i + 1], h = b[0] - a[0], t = borne((z - a[0]) / h, 0, 1);
    const av = coupes[Math.max(0, i - 1)], ap = coupes[Math.min(n - 1, i + 2)], t2 = t * t, t3 = t2 * t, r = [];
    for (let q = 1; q < 4; q++) {
      const ma = (b[q] - av[q]) / (b[0] - av[0]) * h, mb = (ap[q] - a[q]) / (ap[0] - a[0]) * h;
      r.push((2 * t3 - 3 * t2 + 1) * a[q] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[q] + (t3 - t2) * mb);
    }
    return r;
  }
  function carre(t) {                       // t de 0 à 8 -> tour du carré, sens inverse des aiguilles
    t = mod(t, 8);
    return t < 1 ? [1, t] : t < 3 ? [2 - t, 1] : t < 5 ? [-1, 4 - t] : t < 7 ? [t - 6, -1] : [1, t - 8];
  }
  const cote = (s, py) => s > 0 ? mod(py, 8) : 4 - py, dessus = px => 2 - px;

  class Surface {                           // calcule n'importe quel point de la tôle
    constructor(coupes, exposant, m) { this.c = coupes; this.e = exposant; this.m = m; this.z0 = coupes[0][0]; this.z1 = coupes[coupes.length - 1][0]; }
    relief(z, u) {                          // ailes gonflées, flancs creusés, ligne d'épaule
      const m = this.m; if (!m) return 0;
      const [a, b] = m.essieux, g = (v, s) => Math.exp(-((v / s) ** 2));
      return (g(z - a, .46) + g(z - b, .5) * 1.25) * .042 * lisse(-1.1, -.3, u) * (1 - lisse(.55, 1, u))
        - .055 * g(u + .28, .36) * lisse(a + .5, a + .95, z) * (1 - lisse(b - .85, b - .45, z)) + .016 * g(u - .52, .1);
    }
    point(z, t, o = new V3()) {
      const [px, py] = carre(t), [l, bas, haut] = interpoler(this.c, z), e = this.e;
      const k = Math.pow(Math.pow(Math.abs(px), e) + Math.pow(Math.abs(py), e), -1 / e), x = px * k, u = py * k;
      let y = (bas + haut) / 2 + u * (haut - bas) / 2;
      if (this.m && u > .7) y += .02 * Math.exp(-(((Math.abs(x) - .5) / .13) ** 2)) * (1 - lisse(-1.1, -.7, z)) * lisse(this.z0, this.z0 + .5, z);
      if (this.m && u > .6) y += (.4 - this.m.roue * .35) * .36 * lisse(.5, .82, Math.abs(x)) * Math.exp(-(((z - this.m.essieux[0]) / .42) ** 2));   // bosse d'aile avant
      return o.set(x * l * (1 - .06 * Math.max(0, u)) + Math.sign(x) * this.relief(z, u) * Math.pow(Math.abs(x), 5), y, z);
    }
    normale(z, t) {
      const d = .012, a = this.point(z, t + d), b = this.point(z, t - d), c = this.point(Math.min(this.z1, z + d), t), f = this.point(Math.max(this.z0, z - d), t);
      return a.sub(b).cross(c.sub(f)).normalize();
    }
    x(z, y) {                               // largeur du flanc à une hauteur donnée
      const [l, bas, haut] = interpoler(this.c, z), u = borne((y - (bas + haut) / 2) / ((haut - bas) / 2), -.98, .98), k = Math.pow(1 - Math.pow(Math.abs(u), this.e), 1 / this.e);
      return k * l * (1 - .06 * Math.max(0, u)) + this.relief(z, u) * k ** 5;
    }
    /* Ligne posée sur la tôle : pts = [[z, t], ...] */
    trait(tas, pts, largeur, saillie = .004) {
      const P = pts.map(([z, t]) => { const n = this.normale(z, t); return [this.point(z, t).addScaledVector(n, saillie), n]; });
      const bords = P.map(([p, n], i) => {
        const d = new V3().subVectors(P[Math.min(P.length - 1, i + 1)][0], P[Math.max(0, i - 1)][0]).cross(n).normalize().multiplyScalar(largeur / 2);
        return [p.clone().add(d), p.clone().sub(d), n];
      });
      for (let i = 0; i < bords.length - 1; i++) {
        const [a, b, n] = bords[i], [c, d, q] = bords[i + 1];
        tas.tri(a, c, b, n, q, n); tas.tri(b, c, d, n, q, q);
      }
    }
    /* Maillage complet ; choix(z, px, py) donne le matériau, null = trou */
    mailler(sortie, R, K, choix, ajuster) {
      const zs = Array.from({ length: K + 1 }, (_, k) => this.z0 + (this.z1 - this.z0) * (.5 - .5 * Math.cos(k / K * Math.PI)) * .35 + (this.z1 - this.z0) * k / K * .65);
      const pts = zs.map(z => Array.from({ length: R }, (_, i) => { const p = this.point(z, i / R * 8); return ajuster ? ajuster(p, carre(i / R * 8)) : p; }));
      const nor = zs.map(z => Array.from({ length: R }, (_, i) => this.normale(z, i / R * 8)));
      for (let k = 0; k < K; k++) for (let i = 0; i < R; i++) {
        const j = (i + 1) % R, [px, py] = carre((i + .5) / R * 8), nom = choix((zs[k] + zs[k + 1]) / 2, px, py, pts[k][i], pts[k + 1][j]);
        if (!nom) continue;
        const t = sortie[nom];
        t.tri(pts[k][i], pts[k][j], pts[k + 1][i], nor[k][i], nor[k][j], nor[k + 1][i]);
        t.tri(pts[k][j], pts[k + 1][j], pts[k + 1][i], nor[k][j], nor[k + 1][j], nor[k + 1][i]);
      }
      for (const [k, s] of [[0, -1], [K, 1]]) {
        const [, bas, haut] = interpoler(this.c, zs[k]), c = new V3(0, (bas + haut) / 2, zs[k]), n = new V3(0, 0, s);
        for (let i = 0; i < R; i++) { const a = pts[k][i], b = pts[k][(i + 1) % R]; s > 0 ? sortie.corps.tri(c, a, b, n, n, n) : sortie.corps.tri(c, b, a, n, n, n); }
      }
    }
  }
  Tas.prototype.tri = function (a, b, c, na, nb, nc) {
    for (const v of [a, b, c]) this.p.push(v.x, v.y, v.z);
    for (const v of [na, nb, nc]) this.n.push(v.x, v.y, v.z);
    this.u.push(0, 0, 0, 0, 0, 0);
  };
  const suite = (a, b, n, f) => Array.from({ length: n + 1 }, (_, i) => f(a + (b - a) * i / n));

  const geoVoitures = [];
  function geometrieVoiture(i) {
    if (geoVoitures[i]) return geoVoitures[i];
    const m = MODELES[i], S = new Surface(m.coque, 7, m), C = new Surface(m.cabine, 5.5);
    const T = Object.fromEntries(['corps', 'verre', 'noir', 'laque', 'chrome', 'feux', 'avant', 'orange', 'rouge'].map(k => [k, new Tas()]));
    const { corps, noir, laque, chrome, feux, avant, orange, rouge } = T, R = m.roue, Ra = R * 1.13, z = S.z1, za = S.z0, f = m.feux;
    const tube = (r1, r2, l, n = 20, ouvert = false) => new THREE.CylinderGeometry(r1, r2, l, n, 1, ouvert), couche = Math.PI / 2;

    /* tôle, avec de vrais passages de roue */
    const dist = (p, e) => Math.hypot(p.z - e, p.y - R);
    S.mailler(T, 88, 110, (zz, px, py, a, b) => {
      for (const e of m.essieux) {
        const d = Math.hypot((a.z + b.z) / 2 - e, (a.y + b.y) / 2 - R);
        if (py < 1 && d < Ra && Math.abs(a.x + b.x) / 2 > .56) return null;
      }
      return py === -1 ? 'noir' : 'corps';
    }, (p, [px]) => {
      if (Math.abs(px) === 1 && Math.abs(p.x) > .56) for (const e of m.essieux) {
        const d = dist(p, e);
        if (d > Ra - .03 && d < Ra + .03) { p.y = R + (p.y - R) * Ra / d; p.z = e + (p.z - e) * Ra / d; }
      }
      return p;
    });
    for (const e of m.essieux) for (const s of [-1, 1]) {
      const pts = suite(-.32, Math.PI + .32, 30, a => { const y = R + Math.sin(a) * Ra, zz = e + Math.cos(a) * Ra; return new V3(s * (S.x(zz, y) - .006), y, zz); }).filter(p => p.y > interpoler(m.coque, p.z)[1] + .015);
      (m.garde ? noir : corps).ajouter(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, m.garde ? .045 : .017, 8));
      noir.ajouter(tube(Ra * .975, Ra * .975, .34, 32, true), s * .69, R, e, 0, 0, couche);
      noir.ajouter(new THREE.CircleGeometry(Ra, 32), s * .53, R, e, 0, s * couche);
      laque.ajouter(tube(R * .56, R * .56, .025, 32), s * (S.x(e, R + Ra) - .15), R, e, 0, 0, couche);     // disque de frein
      rouge.boite(.07, R * .5, R * .26, s * (S.x(e, R + Ra) - .15), R + R * .1, e + (e < 0 ? 1 : -1) * R * .44, (e < 0 ? 1 : -1) * .25);
    }

    /* cabine : vitres, montants, toit */
    const [t0, t1] = m.toit, [p0, p1] = m.porte;
    C.mailler(T, 72, 60, (zz, px, py) => {
      if (py === 1 && zz > t0 && zz < t1) return 'corps';
      if ((py === 1 && Math.abs(px) > .87) || (Math.abs(px) === 1 && py > .8)) return 'corps';
      if (Math.abs(px) === 1 && zz > m.montant) return 'corps';
      if (Math.abs(px) === 1 && (Math.abs(zz - p1) < .035 || (m.porte2 && Math.abs(zz - m.porte2) < .035))) return 'laque';
      return 'verre';
    });
    for (const q of [t0, t1]) C.trait(laque, suite(-.86, .86, 14, x => [q, dessus(x)]), .035);
    /* habitacle : sièges, volant et pilote casqué, visibles à travers les vitres */
    const hs = interpoler(m.cabine, .25)[2], hb = interpoler(m.coque, .2)[2];
    for (const s of [-1, 1]) {
      noir.boite(.42, hs - hb - .1, .1, s * .33, (hs + hb) / 2 - .08, .5, .16); noir.boite(.24, .15, .09, s * .33, hs - .17, .53, .1);
    }
    corps.ajouter(new THREE.SphereGeometry(.125, 20, 14).scale(1, 1.05, 1.12), -.33, hs - .19, .22);
    laque.ajouter(new THREE.SphereGeometry(.127, 20, 8, 0, 6.3, 1.25, .55).scale(1, 1.05, 1.12), -.33, hs - .19, .215);
    noir.ajouter(new THREE.CapsuleGeometry(.15, .1, 4, 12), -.33, hs - .47, .28);
    noir.ajouter(new THREE.TorusGeometry(.15, .016, 8, 24), -.33, hb + .06, -.18, -.35);
    noir.boite(1.2, .1, .3, 0, hb + .0, -.42);

    /* jointures : portières, capot, coffre, trappe à essence */
    const joint = .011, bp = -.72;
    for (const s of [-1, 1]) {
      const portes = m.porte2 ? [p0, p1, m.porte2] : [p0, p1];
      for (const q of portes) S.trait(noir, suite(bp, .97, 16, y => [q, cote(s, y)]), joint);
      S.trait(noir, suite(p0, portes[portes.length - 1], 16, q => [q, cote(s, bp)]), joint);
      for (const q of portes.slice(1)) {
        const h = S.point(q - .17, cote(s, .62)); corps.ajouter(new THREE.CapsuleGeometry(.014, .15, 4, 8), h.x + s * .014, h.y, h.z, couche);
        noir.boite(.01, .05, .16, h.x - s * .002, h.y - .002, h.z);
      }
      S.trait(noir, suite(za + .3, m.cabine[0][0] - .02, 14, q => [q, dessus(s * .8)]), joint);
      S.trait(noir, suite(m.essieux[0] + .62, m.essieux[1] - .62, 16, q => [q, cote(s, -.9)]), .06, .01);           // bas de caisse
      // prise d'air derrière l'aile avant et répétiteur de clignotant
      S.trait(laque, suite(m.essieux[0] + Ra + .07, m.essieux[0] + Ra + .2, 4, q => [q, cote(s, .1)]), .1, .005);
      S.trait(orange, suite(m.essieux[0] + Ra + .07, m.essieux[0] + Ra + .15, 2, q => [q, cote(s, .5)]), .02, .007);
      if (m.style === 'ronds') S.trait(laque, suite(p1 + .12, p1 + .42, 6, q => [q, cote(s, .15)]), .26, .006);
    }
    S.trait(noir, suite(-.8, .8, 14, x => [za + .3, dessus(x)]), joint);
    S.trait(noir, suite(0, 6.283, 20, a => [m.essieux[1] - .02 + Math.cos(a) * .07, cote(1, .78 + Math.sin(a) * .2)]), .008);
    const zc = Math.min(C.z1 + .05, z - .12);
    if (zc < z - .1) S.trait(noir, suite(-.86, .86, 14, x => [zc, dessus(x)]), joint);
    /* essuie-glaces */
    const ze = m.cabine[0][0] + .1;
    for (const s of [-1, .15]) C.trait(noir, suite(0, 1, 8, k => [ze + k * .16, dessus(s * .7 + k * .62)]), .018, .016);
    if (m.essuie) C.trait(noir, suite(0, 1, 6, k => [C.z1 - .06 - k * .12, dessus(-.05 + k * .6)]), .02, .016);

    /* rétroviseurs et antenne */
    const zr = m.cabine[0][0] + .52, yr = interpoler(m.coque, zr)[2] + .1, xr = S.x(zr, yr - .2);
    for (const s of [-1, 1]) {
      corps.ajouter(new THREE.SphereGeometry(.1, 18, 12).scale(1.05, .66, .6), s * (xr + .07), yr, zr);
      chrome.ajouter(new THREE.CircleGeometry(.075, 18).scale(1.05, .66, 1), s * (xr + .07), yr, zr + .052);
      noir.boite(.18, .025, .05, s * (xr - .06), yr - .06, zr, 0, 0, s * .35);
    }
    const ya = interpoler(m.cabine, t1 - .12)[2];
    laque.ajouter(new THREE.ConeGeometry(.05, .11, 12).scale(.45, 1, 1.6), 0, ya + .045, t1 - .12, .35);

    /* arrière */
    const lr = interpoler(m.coque, z - .05)[0], yb = m.coque[m.coque.length - 1][2];
    noir.boite(lr * 1.86, .2, .26, 0, yb + .03, z - .118); noir.boite(lr * 1.5, .1, .1, 0, yb + .02, z + .01);
    for (let k = -3; k <= 3; k++) noir.boite(.016, .13, .3, k * .13, yb - .1, z - .12);
    noir.boite(lr * 1.72, .012, .02, 0, f + .125, z);
    for (const s of [-1, 1]) {
      noir.boite(.011, .2, .02, s * lr * .8, f + .02, z); orange.boite(.13, .022, .02, s * lr * .74, yb + .1, z + .005);
      for (const k of m.style === 'ronds' ? [.2, .42] : [.62]) {
        const x = s * lr * k, y = yb + (m.style === 'ronds' ? .04 : -.03);
        chrome.ajouter(tube(.052, .052, .16, 24, true), x, y, z + .03, couche); chrome.ajouter(new THREE.TorusGeometry(.052, .009, 8, 24), x, y, z + .11);
        noir.ajouter(new THREE.CircleGeometry(.05, 24), x, y, z + .06);
      }
      if (m.style === 'bandeau') {
        laque.boite(lr * .62, .13, .05, s * lr * .62, f + .01, z); feux.boite(lr * .56, .03, .03, s * lr * .62, f + .045, z + .02);
        for (let k = 0; k < 4; k++) feux.boite(lr * .11, .038, .03, s * lr * (.41 + k * .14), f - .015, z + .02);
      } else if (m.style === 'ronds') {
        for (const k of [.5, .8]) {
          laque.ajouter(tube(.09, .09, .06, 28), s * lr * k, f, z - .005, couche);
          feux.ajouter(new THREE.TorusGeometry(.066, .014, 10, 28), s * lr * k, f, z + .028); feux.ajouter(new THREE.CircleGeometry(.026, 20), s * lr * k, f, z + .029);
        }
      } else if (m.style === 'verticaux') {
        laque.boite(.17, .3, .1, s * lr * .87, f + .02, z - .03); feux.boite(.024, .25, .03, s * lr * .95, f + .02, z + .015); feux.boite(.09, .024, .03, s * lr * .87, f + .13, z + .015);
        feux.boite(.07, .06, .03, s * lr * .85, f + .06, z + .012); avant.boite(.07, .04, .02, s * lr * .85, f - .01, z + .018); orange.boite(.07, .04, .02, s * lr * .85, f - .07, z + .018);
      } else {
        laque.boite(.3, .24, .08, s * lr * .8, f + .0, z - .02); feux.boite(.25, .03, .03, s * lr * .8, f + .085, z + .018); feux.boite(.03, .19, .03, s * lr * .94, f, z + .018);
        feux.boite(.12, .05, .03, s * lr * .77, f + .025, z + .016); avant.boite(.1, .035, .02, s * lr * .77, f - .035, z + .02); orange.boite(.1, .03, .02, s * lr * .77, f - .08, z + .02);
      }
    }
    if (m.style === 'bandeau') feux.boite(lr * .66, .014, .02, 0, f + .045, z + .012);
    chrome.ajouter(new THREE.TorusGeometry(.04, .007, 8, 24), 0, f + .06, z + .008); laque.ajouter(new THREE.CircleGeometry(.038, 20), 0, f + .06, z + .008);
    noir.boite(.62, .17, .02, 0, f - .15, z); chrome.boite(.3, .012, .03, 0, f - .06, z + .01);

    /* avant : optiques, calandre, lame */
    const lf = interpoler(m.coque, za + .05)[0], [, , bf, hf] = m.coque[0], my = (bf + hf) / 2, haut4 = m.garde ? .2 : .1;
    laque.boite(lf * 1.05, (hf - bf) * .62, .05, 0, my - .02, za);
    for (let k = 0; k < (m.garde ? 5 : 4); k++) (m.garde ? chrome : noir).boite(lf * 1.02, .01, .02, 0, my - .07 + k * .035, za - .025);
    chrome.ajouter(new THREE.TorusGeometry(.045, .008, 8, 24), 0, my + .06, za - .035);
    noir.boite(lf * 2.1, .03, .34, 0, bf - .06, za + .16); noir.boite(.5, .11, .02, 0, bf + .03, za - .02);
    for (const s of [-1, 1]) {
      const zp = za + .16, p = S.point(zp, cote(s, .82)), y = p.y - (m.garde ? .1 : .035), x = p.x - s * .2, a = s * -.5;
      laque.boite(.4, haut4 * .9, .2, x, y, zp - .04, 0, a);
      avant.boite(.34, .016, .02, x - s * .0, y + haut4 * .28, zp - .145, 0, a);
      for (const k of [-.1, .04]) avant.ajouter(new THREE.SphereGeometry(.026, 14, 10), x + s * k, y - haut4 * .08, zp - .135 + k * .5);
      laque.boite(.2, .1, .06, s * lf * .86, bf + .06, za + .05, 0, s * -.4);
    }

    /* aileron, barres de toit */
    const [by, bz, bl, bh] = m.becquet;
    corps.ajouter(new THREE.CylinderGeometry(.16, .16, bl, 20).scale(.16, 1, 1), 0, by, bz, 0, 0, couche);
    if (bh) for (const s of [-1, 1]) { laque.boite(.03, bh, .16, s * .5, by - bh / 2, bz - .02, -.12); laque.boite(.022, .17, .38, s * bl / 2, by + .015, bz); }
    feux.boite(.26, .016, .02, 0, bh ? interpoler(m.cabine, t1 + .05)[2] + .012 : by + .0, bh ? t1 + .06 : bz + .158);      // troisième feu stop
    if (m.barres) for (const s of [-1, 1]) {
      chrome.ajouter(new THREE.CapsuleGeometry(.02, 1.6, 4, 10), s * .62, 1.82, .75, couche);
      for (const q of [0, .75, 1.5]) noir.boite(.04, .08, .08, s * .62, 1.78, q);
    }

    /* roue : pneu arrondi, jante propre à chaque modèle */
    const pneu = new Tas(), jante = new Tas(), profil = l => l.map(([r1, x]) => new THREE.Vector2(r1 * R, x));
    pneu.ajouter(new THREE.LatheGeometry(profil([[.7, -.1], [.8, -.122], [.92, -.118], [.985, -.098], [1, -.07], [1, .07], [.985, .098], [.92, .118], [.8, .122], [.7, .1]]), 40), 0, 0, 0, 0, 0, couche);
    jante.ajouter(new THREE.LatheGeometry(profil([[.72, -.112], [.69, -.108], [.65, -.06], [.62, 0], [.65, .06], [.69, .108], [.72, .112]]), 36), 0, 0, 0, 0, 0, couche);
    const [nb, ep, large, dbl] = { double: [5, .045, .034, .13], fins: [10, .035, .026, 0], larges: [7, .04, .06, 0], epais: [6, .06, .085, 0] }[m.rayons];
    for (const s of [-1, 1]) {
      jante.ajouter(new THREE.TorusGeometry(R * .7, .012, 8, 36), s * .11, 0, 0, 0, couche); jante.ajouter(tube(R * .17, R * .14, .05, 16), s * .085, 0, 0, 0, 0, couche * -s);
      for (let k = 0; k < nb; k++) for (const o of dbl ? [-dbl, dbl] : [0]) {
        const a = k / nb * 6.283 + o; jante.boite(ep, R * .6, large, s * .085, Math.cos(a) * R * .39, Math.sin(a) * R * .39, a);
      }
      for (let k = 0; k < 5; k++) { const a = k / 5 * 6.283; pneu.ajouter(tube(.009, .009, .012, 6), s * .112, Math.cos(a) * R * .1, Math.sin(a) * R * .1, 0, 0, couche); }
    }

    const geo = Object.fromEntries(Object.entries(T).map(([k, t]) => [k, t.fin()]));
    return geoVoitures[i] = { ...geo, pneu: pneu.fin(), jante: jante.fin(), numero: geoNumeros(S, C, m), plaque: [f - .15, z + .016], echap: [m.style === 'ronds' ? .42 : .62, yb + (m.style === 'ronds' ? .04 : -.03), z + .1, lr], xRoue: m.essieux.map(e => S.x(e, R + Ra) - .115) };
  }

  /* Numéros de course : épousent la tôle des portières et du toit */
  function geoNumeros(S, C, m) {
    const t = new Tas(), N = 10, [a, b] = m.porte, c = (a + b) / 2 + .02, [, bas, haut] = interpoler(m.coque, c), y0 = (bas + haut) / 2 + .02, r1 = Math.min(.25, (haut - bas) * .36);
    const grille = f => {
      const P = suite(0, 1, N, u => suite(0, 1, N, v => f(u * 2 - 1, v * 2 - 1)));
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]];
        const n = new V3().subVectors(P[i + 1][j], P[i][j]).cross(new V3().subVectors(P[i][j + 1], P[i][j])).normalize();
        for (const [k, l] of q) { const p = P[k][l]; t.p.push(p.x, p.y, p.z); t.n.push(n.x, n.y, n.z); t.u.push(k / N, l / N); }
      }
    };
    for (const s of [-1, 1]) grille((u, v) => { const z = c - s * u * r1, y = y0 + v * r1; return new V3(s * (S.x(z, y) + .008), y, z); });
    const z0 = (m.toit[0] + m.toit[1]) / 2, r2 = Math.min(.27, (m.toit[1] - m.toit[0]) * .4);
    grille((u, v) => { const z = z0 - v * r2, x = u * r2, [l, ba, ha] = interpoler(m.cabine, z); return new V3(x, (ba + ha) / 2 + Math.pow(1 - Math.pow(Math.abs(x / l), 5.5), 1 / 5.5) * (ha - ba) / 2 + .008, z); });
    return t.fin();
  }

  let matCommun;
  const janteMats = new Map();
  function creerVoiture(i, couleur, plaque, numero = 1, habit) {
    const m = MODELES[i], photoG = qualite > 0 && photos.voitures[habit || PAR_MODELE[i]], geo = photoG ? { ...photoG.geo, numero: photoG.numero, plaque: photoG.plaque, echap: photoG.echap } : geometrieVoiture(i);
    matCommun ??= {
      verre: new THREE.MeshPhysicalMaterial({ color: '#0a1016', roughness: .04, clearcoat: 1, envMapIntensity: 1, transparent: true, opacity: .66 }),
      noir: new THREE.MeshStandardMaterial({ color: '#101113', roughness: .7, side: THREE.DoubleSide }),
      laque: new THREE.MeshPhysicalMaterial({ color: '#0b0c0e', roughness: .18, clearcoat: 1, envMapIntensity: .7, side: THREE.DoubleSide }),
      chrome: new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: .2, metalness: 1, side: THREE.DoubleSide }),
      avant: new THREE.MeshStandardMaterial({ color: '#e6edf5', emissive: '#dfeaff', emissiveIntensity: 1.3, roughness: .2 }),
      orange: new THREE.MeshStandardMaterial({ color: '#d9660c', emissive: '#a03c00', emissiveIntensity: .35, roughness: .3 }),
      rouge: new THREE.MeshStandardMaterial({ color: '#b5140f', roughness: .4 }),
      pneu: new THREE.MeshStandardMaterial({ color: '#17171a', roughness: .9, side: THREE.DoubleSide }),
      ombre: new THREE.MeshBasicMaterial({ map: texture(canevas(128, 128, peindreHalo), false), color: '#000', transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    };
    if (!janteMats.has(m.jante)) janteMats.set(m.jante, new THREE.MeshStandardMaterial({ color: m.jante, roughness: .28, metalness: .95, side: THREE.DoubleSide }));
    const g = new THREE.Group(), caisse = new THREE.Group(), roues = [], detail = [];
    g.rotation.order = 'YXZ'; g.add(caisse);
    const U = { uDeg: { value: new THREE.Vector4(0, 0, 0, 0) }, uToit: { value: 0 }, uNeige: { value: 0 }, uSale: { value: 0 }, uGraine: { value: (Number(numero) || 9) * 3.7 }, uTerre: { value: new THREE.Color('#5a4630') }, uPeint: { value: new THREE.Color(couleur).multiplyScalar(.85) } };
    const mats = {
      corps: new THREE.MeshPhysicalMaterial({ color: new THREE.Color(couleur).multiplyScalar(.72), roughness: .42, metalness: .3, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: .75, side: THREE.DoubleSide, shadowSide: THREE.BackSide }),
      feux: new THREE.MeshStandardMaterial({ color: '#5a0806', emissive: '#ff1a10', emissiveIntensity: .8, roughness: .25 }),
      numero: new THREE.MeshStandardMaterial({
        roughness: .45, alphaTest: .5, map: texture(canevas(256, 256, c => {
          if (numero === 'POLICE') { c.fillStyle = '#1746b8'; c.fillRect(0, 74, 256, 108); c.fillStyle = '#fff'; c.font = '800 62px "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('POLICE', 128, 132); return; }
          c.fillStyle = '#f3f2ec'; c.beginPath(); c.arc(128, 128, 122, 0, 7); c.fill(); c.lineWidth = 9; c.strokeStyle = '#15171b'; c.beginPath(); c.arc(128, 128, 108, 0, 7); c.stroke();
          c.fillStyle = '#15171b'; c.font = '800 150px "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(numero, 128, 137);
        }), false),
      }),
    };
    if (photoG) {                             // matières d'origine du modèle, avec la couleur choisie
      const p = photoG.matieres.corps.clone(); p.shadowSide = THREE.BackSide; mats.corps = p;
      if (photoG === photos.voitures.fleche) { p.color.set(couleur).multiplyScalar(.8); p.metalness = .6; p.roughness = .3; }
      if (photoG.matieres.feux) mats.feux = photoG.matieres.feux.clone();
      for (const [nom, x] of Object.entries(photoG.matieres)) if (geo[nom] && (!mats[nom] || nom === 'jante') && !matCommun[nom]) mats[nom] = x.clone();
    }
    for (const nom of photoG ? [...Object.keys(photoG.geo).filter(n => !/^verre/.test(n)), ...(photoG.numero.attributes.position.count ? ['numero'] : []), ...(photoG.geo.verreclair ? ['verreclair'] : []), 'verre'] : ['corps', 'noir', 'laque', 'chrome', 'feux', 'avant', 'orange', 'rouge', 'numero', 'verre']) {
      const me = new THREE.Mesh(geo[nom], habiller(mats[nom] || matCommun[nom].clone(), U, photoG && !['corps', 'feux', 'avant', 'verre', 'orange', 'numero'].includes(nom) ? (/[Ii]nter|Floor|Panel|sombre|Hardware|Dash|verreclair|gyro/.test(nom) ? 'interieur' : 'noir') : nom === 'corps' && photoG && photoG.peinture ? 'corpspeint' : nom));
      me.name = nom; if (nom === 'interieur') detail.push(me);
      me.castShadow = ['corps', 'verre', 'laque', 'Paint 2 Carmine'].includes(nom); me.receiveShadow = false;
      caisse.add(me);
    }
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(.52, .115), new THREE.MeshStandardMaterial({
      roughness: .5, map: texture(canevas(256, 57, (c, l, h) => {
        c.fillStyle = '#eceae2'; c.fillRect(0, 0, l, h); c.fillStyle = '#1c3f94'; c.fillRect(0, 0, 22, h);
        c.fillStyle = '#15171b'; c.font = '700 42px "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(plaque.toUpperCase(), 138, 31, 220);
      }), false),
    }));
    pl.position.set(0, ...geo.plaque); caisse.add(pl);
    if (photoG) for (const w of photoG.roues) {
      const pivot = new THREE.Group(), roue = new THREE.Group();
      for (const [nom, q] of Object.entries(w.geo)) { const me = new THREE.Mesh(q, photoG.matieres[nom]); me.castShadow = /Tire|pneu|jante/.test(nom); roue.add(me); }
      pivot.position.copy(w.c); pivot.add(roue); g.add(pivot); roues.push({ pivot, roue, avant: w.c.z < 0, s: Math.sign(w.c.x) });
    } else m.essieux.forEach((e, k) => {
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group(), roue = new THREE.Group();
        const p = new THREE.Mesh(geo.pneu, matCommun.pneu); p.castShadow = true;
        roue.add(p, new THREE.Mesh(geo.jante, janteMats.get(m.jante)));
        pivot.position.set(s * geo.xRoue[k], m.roue, e); pivot.add(roue); g.add(pivot);
        roues.push({ pivot, roue, avant: e < 0, s });
      }
    });
    const om = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.6), matCommun.ombre);
    om.rotation.x = -Math.PI / 2; om.position.y = .015; g.add(om);
    // flammes de la nitro
    const flammes = new THREE.Group(), [ex, ey, ez, el] = geo.echap;
    for (const s of [-1, 1]) for (const [ray, lon, c, k] of [[.075, .8, '#ff7a1c', 4], [.04, .5, '#9fc4ff', 7]]) {
      const fl = new THREE.Mesh(new THREE.ConeGeometry(ray, lon, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, lon / 2),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), transparent: true, opacity: .75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      fl.position.set(s * ex * el, ey, ez); flammes.add(fl);
    }
    flammes.visible = false; caisse.add(flammes);
    const fini = { g, caisse, roues, detail, U, om, pl, zPlaque: pl.position.z, couleur: new THREE.Color(couleur), feux: mats.feux, flammes, rayon: photoG ? photoG.roues[0].c.y : m.roue, tour: 0, lacet: 0, roulis: 0, tangage: 0, vAvant: 0 };
    armerVoiture(fini);
    return fini;
  }

  /* =================================================================
     C ter. LA FLÈCHE : modèle « Car Concept » (Khronos / Unity Fan, CC BY 4.0)
     Simplifié au chargement : pièces regroupées par matière, logos retirés.
     ================================================================= */
  async function chargerFleche() {
    const gltf = await new THREE.GLTFLoader().parseAsync(octets(await charger('fleche')), '');
    const sc = gltf.scene, E = .94; sc.updateMatrixWorld(true);
    const phare = new THREE.Box3().setFromObject(sc.getObjectByName('BodyHeadlights')).getCenter(new V3());
    const base = new THREE.Matrix4().makeScale(E, E, E); if (phare.z > 0) base.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    const plat = (a, n) => { const t = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) { t[i * n] = a.getX(i); t[i * n + 1] = a.getY(i); if (n > 2) t[i * n + 2] = a.getZ(i); } return new THREE.BufferAttribute(t, n); };
    const tas = {}, roues = {}, plein = {}, matieres = {}, inutile = /WindshieldWipers$|Engine|Pedal|License|Axles|Emblem/;
    let plaque = null;
    sc.traverse(o => {
      if (!o.isMesh) return;
      let nom = '', roue = null; for (let p = o; p; p = p.parent) { if (/^Wheel(Front|Rear)[LR]$/.test(p.name)) roue = p; if (!nom && /[A-Z]/.test(p.name || '')) nom = p.name; }
      if (/License/.test(nom)) { plaque = new THREE.Box3().setFromObject(o).applyMatrix4(base); return; }
      if (inutile.test(nom)) return;
      const s = o.geometry, g = new THREE.BufferGeometry(), M4 = base.clone().multiply(o.matrixWorld), m = o.material, mn = m.name || 'sombre';
      g.setAttribute('position', plat(s.attributes.position, 3)); g.setAttribute('normal', plat(s.attributes.normal, 3));
      g.setAttribute('uv', s.attributes.uv ? plat(s.attributes.uv, 2) : new THREE.BufferAttribute(new Float32Array(s.attributes.position.count * 2), 2));
      g.setAttribute('uv1', s.attributes.uv1 ? plat(s.attributes.uv1, 2) : g.attributes.uv.clone());
      g.setIndex(s.index ? Array.from(s.index.array) : [...Array(s.attributes.position.count).keys()]);
      if (roue && !/BrakePad/.test(nom)) {        // roue : géométrie centrée sur son axe
        const c = new V3().setFromMatrixPosition(roue.matrixWorld).applyMatrix4(base), k = roues[roue.name] ??= { c, m: {} };
        g.applyMatrix4(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z).multiply(M4)); (k.m[mn] ??= []).push(g);
      } else {
        g.applyMatrix4(M4);
        const cle = /Paint 1/.test(mn) ? 'corps' : mn === 'Glass' ? 'verre' : mn === 'Brakelight' ? 'feux' : mn === 'Headlight' ? 'avant' : mn === 'Signallight' ? 'orange' : mn;
        (tas[cle] ??= []).push(g);
        if (/^BodyDoor[RL]Color1$|^BodyRoofPanel$/.test(nom)) plein[nom] = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      }
      if (!matieres[mn]) {
        const c = matieres[mn] = m.clone();
        c.emissiveMap = null; if (!/light/i.test(mn)) c.emissive.set(0);      // les logos étaient dans cette image
        if (mn === 'Tireside') { c.map = c.normalMap = null; c.color.set('#0c0c0d'); c.roughness = .75; }
        if (mn === 'Mirror') { c.roughness = .03; }
      }
    });
    const fondre = l => THREE.BufferGeometryUtils.mergeGeometries(l);
    const boite = new THREE.Box3().setFromBufferAttribute(fondre(tas.corps).attributes.position);
    /* numéros projetés sur les portières et le toit */
    const num = new Tas(), rayon = new THREE.Raycaster(), N = 9;
    const projeter = (mesh, f, dir) => {
      const P = suite(0, 1, N, u => suite(0, 1, N, v => { rayon.set(f(u * 2 - 1, v * 2 - 1), dir); const x = rayon.intersectObject(mesh)[0]; return x ? x.point.addScaledVector(dir, -.006) : null; }));
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const q = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b], [a + 1, b + 1], [a, b + 1]]; if (q.some(([k, l]) => !P[k][l])) continue;
        const n = new V3().subVectors(P[a + 1][b], P[a][b]).cross(new V3().subVectors(P[a][b + 1], P[a][b])).normalize();
        for (const [k, l] of q) { const p = P[k][l]; num.p.push(p.x, p.y, p.z); num.n.push(n.x, n.y, n.z); num.u.push(k / N, l / N); }
      }
    };
    for (const nom of ['BodyDoorRColor1', 'BodyDoorLColor1']) if (plein[nom]) {
      const bx = new THREE.Box3().setFromObject(plein[nom]), c = bx.getCenter(new V3()), s = Math.sign(c.x);
      projeter(plein[nom], (u, v) => new V3(s * 3, c.y + .06 + v * .2, c.z - s * u * .2), new V3(-s, 0, 0));
    }
    if (plein.BodyRoofPanel) { const c = new THREE.Box3().setFromObject(plein.BodyRoofPanel).getCenter(new V3()); projeter(plein.BodyRoofPanel, (u, v) => new V3(c.x + u * .27, 3, c.z - v * .27), new V3(0, -1, 0)); }
    const pc = plaque ? plaque.getCenter(new V3()) : new V3(0, .5, boite.max.z);
    photos.voitures.fleche = {
      echap: [.42, .3, boite.max.z - .02, 1], peinture: false,
      geo: Object.fromEntries(Object.entries(tas).map(([k, l]) => [k, fondre(l)])), numero: num.fin(), matieres,
      roues: Object.values(roues).map(k => ({ c: k.c, geo: Object.fromEntries(Object.entries(k.m).map(([n, l]) => [n, fondre(l)])) })),
      plaque: [pc.y, (plaque ? plaque.max.z : boite.max.z) + .012],
    };
    photos.voitures.fleche.matieres.corps = matieres['Paint 1 Carmine'];
  }

  /* =================================================================
     C quater. AUTRES VOITURES MODÉLISÉES (Sketchfab, CC BY : voir les crédits)
     Fichiers préparés à l'avance : pièces classées par matière, en mètres.
     ================================================================= */
  const VRAIES = {      // porte : hauteur du numéro ; toit : position du numéro ; plaque : hauteur
    coupe:   { porte: .62, toit: .28, plaque: .58, echap: [.52, .3] },
    suv:     { porte: .80, toit: .62, plaque: .86, echap: [.3, .28] },
    hayon:   { porte: .62, toit: .25, plaque: .72, echap: [.45, .26] },
    berline: { porte: .62, toit: .3,  plaque: .66, echap: [.5, .27] },
    police:  { plaque: .92, echap: [.5, .32] },
  };
  const PAR_MODELE = ['coupe', 'fleche', 'hayon', 'suv'];

  async function chargerVoiture(nom) {
    const p = await charger(nom), P = VRAIES[nom], tex = {};
    await Promise.all(Object.entries(p.img).map(async ([k, b]) => {
      const i = new Image(); i.src = 'data:image/' + (k === 'grille' ? 'png' : 'jpeg') + ';base64,' + b; await i.decode();
      tex[k] = texturePhoto(i, !/orm|nor/.test(k), 1);
    }));
    const geo = o => {
      const g = new THREE.BufferGeometry(), q = new Int16Array(octets(o.p)), pos = new Float32Array(q.length); for (let i = 0; i < q.length; i++) pos[i] = q[i] * o.e;
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(octets(o.n)), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(octets(o.u)), 2)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(octets(o.i)), 1)); return g;
    };
    const G = Object.fromEntries(Object.entries(p.geo).map(([k, o]) => [k, geo(o)])), ds = { side: THREE.DoubleSide };
    const orm = k => tex[k] ? { roughnessMap: tex[k], metalnessMap: tex[k], roughness: 1, metalness: 1 } : {};
    const S = THREE.MeshStandardMaterial, matieres = {
      corps: new THREE.MeshPhysicalMaterial({ map: tex.base, ...orm('orm'), normalMap: tex.nor || null, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: .9, metalness: .62, ...ds, ...(nom === 'police' ? { roughness: .35, metalness: .1 } : {}) }),
      interieur: new S({ map: tex.int || null, color: tex.int ? '#ffffff' : '#141518', normalMap: tex.intnor || null, roughness: .8, ...ds }),
      jante: new S({ map: tex.roue || tex.base, ...orm('roueorm'), normalMap: tex.rouenor || null, ...(tex.roueorm ? {} : { roughness: .5, metalness: .25 }), ...ds }),
      pneu: new S({ map: tex.pneu || null, normalMap: tex.pneunor || null, roughness: .88, ...ds }),
      grille: new S({ map: tex.grille || null, alphaTest: .4, roughness: .4, metalness: .5, ...ds }),
      verreclair: new THREE.MeshPhysicalMaterial({ color: '#dfe6ee', roughness: .05, transparent: true, opacity: .2, clearcoat: 1, depthWrite: false }),
      gyroR: new S({ color: '#c01010', emissive: '#ff1a1a', emissiveIntensity: .2, roughness: .2 }), gyroB: new S({ color: '#1030c0', emissive: '#1f4dff', emissiveIntensity: .2, roughness: .2 }),
    };
    if (tex.optique) matieres.feux = new S({ map: tex.optique, emissive: '#ffffff', emissiveMap: tex.rouge, roughness: .15 });

    /* numéros projetés sur les portes et le toit, plaque posée sur l'arrière */
    const num = new Tas(), rayon = new THREE.Raycaster(), N = 9;
    const extrait = (cles, garder) => {
      const ix = [], ps = [];
      for (const k of cles) { const g = G[k]; if (!g) continue; const a = g.attributes.position.array, t = g.index.array; for (let i = 0; i < t.length; i += 3) { const c = [0, 1, 2].map(q => (a[t[i] * 3 + q] + a[t[i + 1] * 3 + q] + a[t[i + 2] * 3 + q]) / 3); if (garder(...c)) for (let q = 0; q < 3; q++) { ps.push(a[t[i + q] * 3], a[t[i + q] * 3 + 1], a[t[i + q] * 3 + 2]); ix.push(ix.length); } } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3)); g.setIndex(ix); return new THREE.Mesh(g, new THREE.MeshBasicMaterial(ds));
    };
    const projeter = (mesh, f, dir) => {
      const Q = suite(0, 1, N, u => suite(0, 1, N, v => { rayon.set(f(u * 2 - 1, v * 2 - 1), dir); const x = rayon.intersectObject(mesh)[0]; return x ? x.point.addScaledVector(dir, -.016) : null; }));
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const q = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b], [a + 1, b + 1], [a, b + 1]]; if (q.some(([k, l]) => !Q[k][l])) continue;
        const n = new V3().subVectors(Q[a + 1][b], Q[a][b]).cross(new V3().subVectors(Q[a][b + 1], Q[a][b])).normalize();
        for (const [k, l] of q) { const x = Q[k][l]; num.p.push(x.x, x.y, x.z); num.n.push(n.x, n.y, n.z); num.u.push(k / N, l / N); }
      }
    };
    if (P.porte) for (const s of [-1, 1]) projeter(extrait(['corps'], (x, y, z) => x * s > .4 && Math.abs(z + .05) < .7 && Math.abs(y - P.porte) < .5), (u, v) => new V3(s * 3, P.porte + v * .2, -.05 - s * u * .2), new V3(-s, 0, 0));
    if (P.toit !== undefined) projeter(extrait(['corps', 'verre', 'laque'], (x, y, z) => y > .95 && Math.abs(x) < .7 && Math.abs(z - P.toit) < .8), (u, v) => new V3(u * .25, 3, P.toit - v * .25), new V3(0, -1, 0));
    rayon.set(new V3(0, P.plaque, 4), new V3(0, 0, -1));
    const x = rayon.intersectObject(extrait(['corps', 'laque', 'noir'], (a, b, c) => c > 1.2 && Math.abs(a) < 1 && Math.abs(b - P.plaque) < .5))[0], arr = x ? x.point.z : 2.1;
    photos.voitures[nom] = {
      geo: G, numero: num.fin(), matieres, peinture: nom !== 'police', plaque: [P.plaque, arr + .02], echap: [P.echap[0], P.echap[1], 2.1, 1],
      roues: p.roues.map(w => ({ c: new V3(...w.c), geo: Object.fromEntries(Object.entries(w.geo).map(([k, o]) => [k, geo(o)])) })),
    };
  }

  /* =================================================================
     C quinquies. QUARTIER DE MIAMI (d'après « Miami City Scene » de abhayexe, Sketchfab)
     Toutes les façades partagent une seule matière : 1 dessin par type d'immeuble.
     ================================================================= */
  async function chargerMiami() {
    const p = await charger('miami'), T = 512, N = p.img.length + 1, pix = new Uint8Array(T * T * 4 * N).fill(255);
    const toileT = canevas(T, T, () => {}).getContext('2d', { willReadFrequently: true });
    const imgs = await Promise.all(p.img.map(photo));
    imgs.forEach((im, i) => { toileT.drawImage(im, 0, 0, T, T); pix.set(toileT.getImageData(0, 0, T, T).data, (i + 1) * T * T * 4); });
    const t = new THREE.DataArrayTexture(pix, T, T, N); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTex = { value: t }; sh.uniforms.uNuit = nuitU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float couche; varying float vC; varying vec2 vU; varying vec3 vL;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vC = couche; vU = uv; vL = position;
          #ifdef USE_INSTANCING
          vL += vec3(floor(instanceMatrix[0].x * 0.) + float(gl_InstanceID % 7) * 37.);
          #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          uniform highp sampler2DArray uTex; uniform float uNuit; varying float vC; varying vec2 vU; varying vec3 vL;
          float hv(vec3 p){ return fract(sin(dot(p, vec3(12.98, 78.23, 37.7))) * 43758.54); }`)
        .replace('#include <map_fragment>', `float cq = floor(vC + .5), ens = step(127.5, cq); cq -= ens * 128.; float vitre = step(63.5, cq); cq -= vitre * 64.;
          vec3 tx = texture(uTex, vec3(vU, cq)).rgb; diffuseColor.rgb *= tx;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(.75, .12, smoothstep(.55, .15, dot(tx, vec3(.33)))), vitre);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vitre * .35 * smoothstep(.5, .2, dot(tx, vec3(.33)));')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 cel = floor(vec3(vL.x / 3.1, vL.y / 3.3, vL.z / 3.1) + .01); float a = hv(cel), rdc = step(vL.y, 5.2);
            vec3 teinte = a < .3 ? mix(vec3(1., .62, .3), vec3(.7, .82, 1.), step(.25, a)) : vec3(0.);
            float bord = smoothstep(.0, .12, dot(tx, vec3(.33)));
            totalEmissiveRadiance += uNuit * vitre * mix(teinte * (.2 + .8 * hv(cel + 5.)) * (.25 + bord * .75), tx * .85 * vec3(1., .86, .68), rdc);
            totalEmissiveRadiance += ens * diffuseColor.rgb * mix(.12, 1.9, uNuit); }`);
    };
    const G = {};
    for (const [k, o] of Object.entries(p.geo)) {
      const g = new THREE.BufferGeometry(), q = new Int16Array(octets(o.p)), pos = new Float32Array(q.length); for (let i = 0; i < q.length; i++) pos[i] = q[i] * o.e;
      const u8 = new Uint8Array(octets(o.c)), col = new Float32Array(u8.length); for (let i = 0; i < u8.length; i++) col[i] = u8[i] / 255;
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(octets(o.n)), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(octets(o.u)), 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('couche', new THREE.BufferAttribute(new Uint8Array(octets(o.l)), 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(octets(o.i)), 1));
      G[k] = { geo: g, t: o.t };
      lots['m_' + k] = new Lot(g, mat, p.bat.includes(k) || p.loin.includes(k) ? 24 : 160, !p.loin.includes(k));
      if (!p.bat.includes(k) && !p.loin.includes(k)) lots['m_' + k].m.receiveShadow = false; else lots['m_' + k].m.receiveShadow = true;
    }
    photos.miami = { taille: Object.fromEntries(Object.entries(G).map(([k, v]) => [k, v.t])), bat: p.bat, loin: p.loin };
  }

  /* Range les immeubles bout à bout des deux côtés, en suivant les virages */
  let rue = [];
  function construireRue() {
    rue = [];
    if (!amb.urbain || !photos.miami) return;
    rue = segments.map(() => []);
    const al = alea(circuit.id === 'ville' ? 61 : 23), P = photos.miami, pas = SEG * M, E = .82;
    for (const c of [-1, 1]) {
      let i = c > 0 ? 14 : 4, dernier = '';
      while (i < NB_SEG - 20) {
        let k; do k = P.bat[Math.floor(al() * P.bat.length)]; while (k === dernier); dernier = k;
        const [tx, , tz] = P.taille[k], tourne = tx > tz, L0 = Math.max(tx, tz) * E, prof = Math.min(tx, tz) * E, n = Math.ceil(L0 / pas), m = Math.min(NB_SEG - 1, i + (n >> 1));
        let cb = 0; for (let q = i; q < Math.min(NB_SEG, i + n); q++) cb = Math.max(cb, segments[q].courbe * c);      // virage vers cet immeuble
        const fleche = (L0 / 2) ** 2 * cb * .00367 / 2;
        rue[m].push({ lot: 'm_' + k, x: c * (18.5 + prof / 2 + fleche), a: (tourne ? Math.PI / 2 : 0) + (c > 0 ? Math.PI : 0), e: E, bord: 18.5 + fleche });
        i += n + 6 + Math.floor(al() * 8) + (al() < .2 ? 30 : 0);
      }
      for (let q = 20; q < NB_SEG; q += 60 + Math.floor(al() * 60)) { const k = P.loin[Math.floor(al() * P.loin.length)]; rue[q].push({ lot: 'm_' + k, x: c * (105 + al() * 120), a: 0, e: .85 + al() * .5 }); }
    }
  }

  /* =================================================================
     C bis. NEIGE, SALETÉ ET TÔLE FROISSÉE
     Ajoutés dans le programme de la carte graphique, donc sans ralentir.
     deg = dégâts (avant, arrière, gauche, droite)
     ================================================================= */
  const BRUIT_GLSL = `
    uniform vec4 uDeg; uniform float uToit, uNeige, uSale, uGraine; uniform vec3 uTerre, uPeint;
    float ha(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float br(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      return mix(mix(mix(ha(i), ha(i + vec3(1,0,0)), f.x), mix(ha(i + vec3(0,1,0)), ha(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(ha(i + vec3(0,0,1)), ha(i + vec3(1,0,1)), f.x), mix(ha(i + vec3(0,1,1)), ha(i + vec3(1,1,1)), f.x), f.y), f.z); }
    vec4 zones(vec3 p){ float mil = 1. - smoothstep(1.2, 2., abs(p.z));
      return uDeg * vec4(1. - smoothstep(-2.05, -.95, p.z), smoothstep(1.05, 2.05, p.z), smoothstep(.45, .85, -p.x) * mil, smoothstep(.45, .85, p.x) * mil); }`;

  function habiller(mat, U, type) {
    const peinture = type === 'corpspeint', genre = peinture ? 'corps' : type;
    mat.customProgramCacheKey = () => 'voiture-' + type;
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vNo;' + BRUIT_GLSL)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vP = position; vNo = normal;
          { vec4 z = zones(position); vec3 q = position + uGraine; float a = br(q * 2.6), b = br(q * 7.), c = br(q * 5. + 9.);
            transformed.z += z.x * (.24 + .34 * (a - .3) + .12 * (b - .5)) - z.y * (.2 + .3 * (a - .3) + .1 * (b - .5));
            transformed.y += (z.x + z.y) * (.2 * (c - .45) + .07 * (b - .5)) * smoothstep(.25, .7, position.y);
            transformed.x += z.z * (.05 + .2 * a * b + .08 * (c - .5)) - z.w * (.05 + .2 * a * b + .08 * (c - .5));
            transformed.x *= 1. - (z.x + z.y) * .1 * b;
            transformed.y -= uToit * smoothstep(.85, 1.25, position.y) * (.05 + .16 * a); }`);
      const zone = `vec4 zz = zones(vP); float dz = clamp(max(max(zz.x, zz.y), max(zz.z, zz.w)) + uToit * .5 * smoothstep(.95, 1.3, vP.y), 0., 1.);
        float n1 = br(vP * 5. + uGraine), n2 = br(vP * 24.), couvre = 0.;`;
      const salete = `
        { float ray = smoothstep(.56, .7, br(vec3(vP.x * 5., vP.y * 70., vP.z * 4.) + uGraine)) * smoothstep(.25, .5, n1);
          float racle = smoothstep(1. - dz * .75, 1.12 - dz * .75, n1 * .7 + n2 * .3);
          diffuseColor.rgb = mix(diffuseColor.rgb, ${genre === 'corps' ? 'vec3(.34, .35, .37)' : 'vec3(.09)'}, ray * smoothstep(.04, .3, dz) * .85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05), racle * .75); couvre = max(couvre, racle * .8);
          float boue = clamp(uSale * 1.5 * (1. - smoothstep(.15, 1.05, vP.y + (n1 - .5) * .7)) * (.45 + n2) + uSale * .22 * n1, 0., .93);
          diffuseColor.rgb = mix(diffuseColor.rgb, uTerre * (.75 + n2 * .4), boue); couvre = max(couvre, boue); }`;
      const neige = f => `
        { float haut = smoothstep(.45, .92, vNo.y) + .5 * smoothstep(.5, .95, abs(vNo.z)) * smoothstep(.95, .3, vP.y);
          float k = uNeige * ${f}; k = smoothstep(1. - k, 1.22 - k, haut * (.55 + .45 * n1) + (n2 - .5) * .12) * step(.001, uNeige);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .96) * (.93 + .1 * n2), k); couvre = max(couvre, k); }`;
      let code = (peinture ? `{ float pm = texture2D(roughnessMap, vRoughnessMapUv).r; diffuseColor.rgb = mix(diffuseColor.rgb, uPeint * clamp(diffuseColor.r * 1.32, 0., 1.4), smoothstep(.35, .65, pm)); }\n` : '') + zone + (genre === 'verre' ? `
          { float cote = step(0., vP.z - .55); vec2 q = vec2(vP.x + .22, vP.y - 1.02) * (1. - 2. * step(.5, cote) * .0);
            float degat = max(cote > .5 ? uDeg.y : uDeg.x, uToit) , d = length(q), an = atan(q.y, q.x);
            float rayon = abs(fract(an * 2.2 + n1 * .5 + br(vec3(q * 9., 3.)) * .35) - .5) * d * 2.2, anneau = abs(fract(d * 7. + br(vec3(an * 3., 1., 2.)) * .6) - .5) * .13;
            float f = (1. - smoothstep(.004, .012, min(rayon, anneau + smoothstep(.1, .5, d) * .03))) * step(abs(vNo.x), .72) * smoothstep(.35, .5, degat) * (1. - smoothstep(degat * .5, degat * .95 + .1, d));
            diffuseColor = mix(diffuseColor, vec4(.8, .85, .9, .95), f); couvre = max(couvre, f); }
          { float bord = smoothstep(.36, .66, abs(vP.x) + (n1 - .5) * .22); float k = uNeige * (vNo.z < -.1 ? bord : .5 + .5 * n1) * smoothstep(.25, .6, vNo.y) * smoothstep(.35, .7, n1 * .6 + uNeige * .55);
            diffuseColor = mix(diffuseColor, vec4(.86, .9, .96, 1.), k); couvre = max(couvre, k); }`
        : genre === 'interieur' ? '' : salete + neige(genre === 'corps' ? '1.' : '.75'));
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vNo;' + BRUIT_GLSL)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + code)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, couvre);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - couvre;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 plat = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, plat, smoothstep(.05, .4, dz) * .8));${genre === 'corps' ? ' normal = normalize(normal + (vec3(br(vP * 240.), br(vP * 240. + 7.), br(vP * 240. + 13.)) - .5) * .05 * (1. - smoothstep(4., 12., vViewPosition.z)) * (1. - couvre));' : ''} }`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
          material.clearcoat *= (1. - couvre) * (1. - dz * .6);
          #endif`)
        .replace('#include <emissivemap_fragment>', genre === 'feux' ? '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1. - step(vP.x < 0. ? .5 : .8, uDeg.y) * .96;'
          : genre === 'avant' ? '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1. - step(vP.x > 0. ? .45 : .75, uDeg.x) * .96;' : '#include <emissivemap_fragment>');
    };
    return mat;
  }

  /* =================================================================
     C sexies. COMBAT : symboles au sol, pièges, projectiles, boucliers, barres de vie
     ================================================================= */
  const symbole = type => canevas(256, 256, g => {
    const c = { nitro: '#ff4fc3', balles: '#ffc02e', missiles: '#ff7a1f', huile: '#b07cff', boucliers: '#3fa9ff', soin: '#45e06a', danger: '#ff3b30' }[type];
    g.strokeStyle = g.fillStyle = c; g.lineWidth = 12; g.lineJoin = g.lineCap = 'round';
    g.globalAlpha = .22; g.beginPath(); g.roundRect(14, 14, 228, 228, 34); g.fill(); g.globalAlpha = 1; g.stroke();
    if (type === 'soin') { g.fillRect(104, 58, 48, 140); g.fillRect(58, 104, 140, 48); }
    else if (type === 'boucliers') { g.beginPath(); g.moveTo(128, 48); g.lineTo(196, 72); g.quadraticCurveTo(200, 164, 128, 210); g.quadraticCurveTo(56, 164, 60, 72); g.closePath(); g.fill(); }
    else if (type === 'nitro') { g.beginPath(); g.moveTo(146, 40); g.lineTo(66, 142); g.lineTo(120, 142); g.lineTo(104, 216); g.lineTo(190, 106); g.lineTo(134, 106); g.closePath(); g.fill(); }
    else if (type === 'balles') for (const x of [76, 128, 180]) { g.beginPath(); g.moveTo(x - 17, 118); g.quadraticCurveTo(x - 15, 64, x, 50); g.quadraticCurveTo(x + 15, 64, x + 17, 118); g.closePath(); g.fill(); g.fillRect(x - 17, 128, 34, 62); g.fillRect(x - 21, 196, 42, 12); }
    else if (type === 'missiles') { g.translate(128, 128); g.rotate(.7); g.beginPath(); g.moveTo(0, -92); g.quadraticCurveTo(24, -62, 22, -30); g.lineTo(22, 48); g.lineTo(-22, 48); g.lineTo(-22, -30); g.quadraticCurveTo(-24, -62, 0, -92); g.fill(); g.beginPath(); g.moveTo(-22, 12); g.lineTo(-52, 62); g.lineTo(52, 62); g.lineTo(22, 12); g.fill(); g.fillRect(-11, 68, 22, 22); }
    else if (type === 'huile') { g.beginPath(); g.moveTo(128, 42); g.bezierCurveTo(166, 100, 188, 126, 188, 154); g.arc(128, 154, 60, 0, Math.PI); g.bezierCurveTo(68, 126, 90, 100, 128, 42); g.fill(); }
    else { g.beginPath(); g.moveTo(128, 46); g.lineTo(212, 200); g.lineTo(44, 200); g.closePath(); g.stroke(); g.fillRect(119, 96, 18, 58); g.beginPath(); g.arc(128, 176, 11, 0, 7); g.fill(); }
  });
  function lotsCombat(plat, cube, halo) {
    const sol = t => new THREE.MeshBasicMaterial({ map: texture(symbole(t), false), color: new THREE.Color('#fff').multiplyScalar(1.7), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const uni = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), fog: false }), S = p => new THREE.MeshStandardMaterial(p);
    const mine = new Tas().ajouter(new THREE.CylinderGeometry(.42, .55, .16, 20), 0, .08, 0).ajouter(new THREE.SphereGeometry(.3, 18, 8, 0, 6.3, 0, 1.5), 0, .14, 0);
    for (let k = 0; k < 6; k++) mine.ajouter(new THREE.ConeGeometry(.05, .18, 6), Math.cos(k * 1.047) * .4, .22, Math.sin(k * 1.047) * .4);
    const herse = new Tas().boite(4.2, .05, .36, 0, .03, 0); for (let k = 0; k < 34; k++) herse.ajouter(new THREE.ConeGeometry(.05, .2, 5), -2 + k * .121, .14, k % 2 ? .1 : -.1);
    const missile = new Tas().ajouter(new THREE.CylinderGeometry(.11, .11, 1, 12), 0, 0, 0, Math.PI / 2).ajouter(new THREE.ConeGeometry(.11, .34, 12), 0, 0, -.67, -Math.PI / 2).boite(.5, .03, .2, 0, 0, .42).boite(.03, .5, .2, 0, 0, .42);
    const debout = new THREE.PlaneGeometry(1, 1);
    return {
      ...Object.fromEntries(['nitro', 'balles', 'missiles', 'huile', 'boucliers', 'soin', 'danger'].flatMap(t => { const m = sol(t); return [['c_' + t, new Lot(plat, m, 40, false)], ['i_' + t, new Lot(debout, m, 40, false)]]; })),
      mine: new Lot(mine.fin(), S({ color: '#24262b', roughness: .4, metalness: .7 }), 40), herse: new Lot(herse.fin(), S({ color: '#8d939c', roughness: .3, metalness: .9 }), 40),
      voyant: new Lot(new THREE.SphereGeometry(.09, 10, 8), uni('#ff2a1a', 7), 40, false),
      missile3d: new Lot(missile.fin(), S({ color: '#d9dcd2', roughness: .4, metalness: .3 }), 20), feu: new Lot(new THREE.SphereGeometry(.16, 10, 8).scale(1, 1, 2.4), uni('#ff9a3a', 9), 20, false),
      balle3d: new Lot(cube, uni('#ffd27a', 6), 60, false),
      huile3d: new Lot(plat, S({ map: texture(canevas(256, 256, g => { const al = alea(3); for (let i = 0; i < 26; i++) { const a = al() * 6.3, d = Math.sqrt(al()) * 78; g.fillStyle = 'rgba(8,8,12,.9)'; g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 18 + al() * 28, 0, 7); g.fill(); } }), false), transparent: true, depthWrite: false, roughness: .04, metalness: .35, envMapIntensity: 1.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 30, false),
      pvFond: new Lot(debout, uni('#0b0f16'), 20, false), pvVert: new Lot(debout, uni('#46d160', 1.3), 20, false), pvJaune: new Lot(debout, uni('#ffc233', 1.3), 20, false), pvRouge: new Lot(debout, uni('#ff4436', 1.5), 20, false),
    };
  }

  let matBulle, geoArme;
  function armerVoiture(v) {                  // mitrailleuse sur le toit et bulle du bouclier
    const b = new THREE.Box3(); v.caisse.updateMatrixWorld(true);
    v.caisse.traverse(o => { if (o.isMesh && o.geometry.attributes.position?.count > 200) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox); } });
    v.haut = Math.min(2, b.max.y || 1.3);
    if (!geoArme) {
      const t = new Tas().ajouter(new THREE.CylinderGeometry(.16, .22, .14, 14), 0, .05, 0).boite(.34, .16, .5, 0, .2, 0).boite(.1, .1, .3, .26, .2, .05);
      for (const s of [-1, 1]) t.ajouter(new THREE.CylinderGeometry(.032, .032, .9, 10), s * .09, .21, -.6, Math.PI / 2).ajouter(new THREE.CylinderGeometry(.048, .048, .16, 10), s * .09, .21, -1.02, Math.PI / 2);
      geoArme = t.fin();
      matBulle = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
        vertexShader: 'varying vec3 n, p, l; void main(){ l = position; n = normalMatrix * normal; vec4 q = modelViewMatrix * vec4(position, 1.); p = -q.xyz; gl_Position = projectionMatrix * q; }',
        fragmentShader: `varying vec3 n, p, l; uniform float t; void main(){ float f = pow(1. - abs(dot(normalize(n), normalize(p))), 2.2); vec2 h = abs(fract(vec2(l.y * 5. + l.x * 2.5, l.z * 5. - l.x * 2.5) + t * .15) - .5);
          float r = smoothstep(.44, .5, max(h.x, h.y)) * .35; gl_FragColor = vec4(vec3(.25, .65, 1.) * (f * 2.2 + r + .05), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          }`,
      });
    }
    v.arme = new THREE.Mesh(geoArme, matCommun.noir); v.arme.position.set(0, v.haut - .03, .1); v.arme.castShadow = true; v.arme.visible = false; v.caisse.add(v.arme);
    v.bulle = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20).scale(1.55, 1.25, 2.75), matBulle); v.bulle.position.y = .65; v.bulle.visible = false; v.g.add(v.bulle);
  }

  function majCombat(dCam) {
    if (matBulle) matBulle.uniforms.t.value = horloge;
    if (!combat) return;
    const q = new V3(), vers = d => (d - dCam) * M, bat = .5 + .5 * Math.sin(horloge * 5);
    for (const c of Combat.cases) {
      if (c.vide > 0) continue;
      const s = mod(c.d - dCam + 18000, LONGUEUR) * M - 18000 * M; if (s < -50 || s > 260) continue;
      const p = placer(s, c.x * BORD, q); p.y += .035;
      if (c.type === 'mine' || c.type === 'herse') {
        lots.c_danger.mettre(p, -p.a, 2.3, 1, 2.3); lots[c.type].mettre(p, -p.a, 1, 1, 1);
        if (c.type === 'mine') { p.y += .47; if (bat > .5) lots.voyant.mettre(p, 0, 1, 1, 1); }
      } else { lots['c_' + c.type].mettre(p, -p.a, 2.7, 1, 2.7); p.y += 1.15 + bat * .15; lots['i_' + c.type].mettre(p, horloge * 1.8 + c.x, .95, .95, .95); }
    }
    for (const f of Combat.flaques) { const s = vers(f.d); if (s < -50 || s > 200) continue; const p = placer(s, f.x * BORD, q), e = Math.min(1, f.t * 4 + .3) * 3.6; p.y += .02; lots.huile3d.mettre(p, -p.a + f.d, e, 1, e); }
    for (const m of Combat.missiles) {
      const s = vers(m.d); if (s < -50 || s > 300) continue;
      const p = placer(s, m.x * BORD, q); p.y += .8; lots.missile3d.mettre(p, -p.a, 1.3, 1.3, 1.3);
      const f = placer(s - 1, m.x * BORD, q); f.y += .8; lots.feu.mettre(f, -f.a, 1, 1, .8 + Math.random() * .6);
      if (etat === 'course') for (let i = 0; i < 2; i++) poussieres.emettre(m.d - (1.3 + i * .6) / M, m.x * BORD, [.75, .74, .72], .5, .9, { y: .8, vx: (Math.random() - .5) * .6, vy: .2, alpha: .4, gros: 2.6 });
    }
    for (const b of Combat.tirs) { const s = vers(b.d); if (s < 0 || s > 120) continue; const p = placer(s, b.x * BORD, q); p.y += 1.05; lots.balle3d.mettre(p, -p.a, .05, .05, 2.2); }
    for (const o of [...rivaux, ...policiers]) {                       // barres de vie
      const s = vers(o.d); if (o.detruit || o.mode === 'absent' || s < 4 || s > 60 || (o.police && o.mode === 'gare')) continue;
      const v = o.police ? vPolice[policiers.indexOf(o)] : vRivaux[rivaux.indexOf(o)], p = placer(s, o.x * BORD, q), k = Math.max(0, o.pv / o.pvMax), e = 1 + Math.max(0, s - 14) * .025;
      p.y += (v?.haut || 1.4) + .75 + o.saut; lots.pvFond.mettre(p, 0, 1.56 * e, .2 * e, 1);
      p.x -= .75 * e * (1 - k); p.z += .03; lots[k > .6 ? 'pvVert' : k > .3 ? 'pvJaune' : 'pvRouge'].mettre(p, 0, 1.5 * e * k, .13 * e, 1);
    }
  }

  function explosion(d, x, taille) {
    if (Math.abs(d - joueur.d) * M > 220) return;
    const h = Math.random, X = x * BORD;
    for (let i = 0; i < 26 * taille; i++) poussieres.emettre(d + (h() - .5) * 2.4 / M, X + (h() - .5) * 2, h() < .5 ? [7, 2.6, .6] : [5, 1.2, .2], (.7 + h() * 1.1) * taille, .28 + h() * .4, { y: .4 + h(), vx: (h() - .5) * 6, vy: 1.5 + h() * 5, alpha: .8, gros: 2 });
    for (let i = 0; i < 20 * taille; i++) { const n = .06 + h() * .14; poussieres.emettre(d + (h() - .5) * 3 / M, X + (h() - .5) * 2.4, [n, n, n], (1 + h() * 1.2) * taille, 1 + h() * 1.3, { y: .8 + h(), vx: (h() - .5) * 3, vy: 2 + h() * 3, alpha: .55, gros: 2.6 }); }
    for (let i = 0; i < 40 * taille; i++) poussieres.emettre(d, X, [9, 4.6, 1.3], .06 + h() * .06, .5 + h() * .7, { y: .6, vx: (h() - .5) * 16, vy: 3 + h() * 8, vd: (h() - .5) * 18, poids: 11, alpha: 1, gros: .2 });
  }

  /* =================================================================
     D. INSTALLATION DE LA SCÈNE
     ================================================================= */
  function initialiser(canvas) {
    toile = canvas;
    r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.setClearColor(0, 0);
    scene = new THREE.Scene(); scene.fog = new THREE.FogExp2('#fff', 0.004);
    cam = new THREE.PerspectiveCamera(CHAMP, 1, 0.25, 3200);
    pmrem = new THREE.PMREMGenerator(r);

    soleil = new THREE.DirectionalLight('#fff', 3); soleil.castShadow = true;
    const sc = soleil.shadow.camera; sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 190;
    soleil.shadow.bias = -0.0006; soleil.shadow.normalBias = 0.07;
    ambiant = new THREE.HemisphereLight('#fff', '#888', 1);
    scene.add(soleil, soleil.target, ambiant);
    phares = new THREE.SpotLight('#fff3da', 420, 90, 0.42, 0.9, 1.5); phares.visible = false;
    scene.add(phares, phares.target);

    /* ciel */
    cielGroupe = new THREE.Group(); scene.add(cielGroupe);
    cielMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: null }, e: { value: 0 }, g: { value: 1.25 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D t; uniform float e, g; varying vec3 d;
        void main(){ vec3 n = normalize(d); vec2 uv = vec2(atan(n.z, n.x) * .15915494 + .5, asin(clamp(n.y, -1., 1.)) * .31830989 + .5);
        gl_FragColor = vec4(texture2D(t, uv).rgb * g * (1. + e * 2.4) + e * vec3(.05, .06, .09), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), cielMat); dome.renderOrder = -10; dome.frustumCulled = false;
    const halo = texture(canevas(128, 128, peindreHalo), false);
    astre = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    const pe = [], al = alea(77);
    for (let i = 0; i < 900; i++) { const a = al() * 6.283, y = 0.06 + al() * 0.94, q = Math.sqrt(1 - y * y); pe.push(Math.cos(a) * q * 2500, y * 2500, Math.sin(a) * q * 2500); }
    etoiles = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pe, 3)),
      new THREE.PointsMaterial({ color: '#cfdcff', size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: .8, depthWrite: false }));
    monts = new THREE.Mesh(new THREE.BufferGeometry(), detailler(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }), { ech: .018, relief: 26, etire: 1.7, contraste: .75 }));
    monts.frustumCulled = false;
    cielGroupe.add(dome, astre, etoiles, monts);

    /* route et terrain */
    const tr = texture(textureRoute());
    routes = { normale: tr, neige: null, desert: null };
    // flaques : zones lisses du bitume mouillé (canal vert = rugosité)
    const fl = texture(canevas(256, 512, (g, l, h) => pixels(g, l, h, (x, y, o) => { const n = fractal(x / l * 4, y / h * 8, 8, 4), k = lisse(.5, .6, n); o[0] = o[2] = 0; o[1] = melange(105, 8, k) + n * 20; })));
    fl.colorSpace = THREE.NoColorSpace; fl.repeat.set(1, .22); routes.flaques = fl;
    routeMat = new THREE.MeshStandardMaterial({ map: tr, bumpMap: tr, bumpScale: 1.2, roughness: .9 });
    routeMat.onBeforeCompile = sh => {        // le canal alpha dit au mode Ultra à quel point la route reflète
      sh.uniforms.uRefl = reflU; sh.uniforms.uDetail = detailU;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRefl, uDetail;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          { float pres = uDetail * (1. - smoothstep(6., 26., vViewPosition.z)); vec3 fin = texture2D(map, vec2(.06 + .22 * abs(fract(vMapUv.x * 3.) * 2. - 1.), vMapUv.y * 3.3)).rgb; diffuseColor.rgb *= mix(1., clamp(dot(fin, vec3(.33)) / .085, .55, 1.7), pres * .55); }`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          { float nv = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.); gl_FragColor.a = 1. - uRefl * mix(.1, 1., pow(1. - nv, 2.6)) * (1. - roughnessFactor * .78); }`);
    };
    solMat = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, envMapIntensity: .5 });
    solMat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, solU);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uMoy;')
        .replace('#include <map_fragment>', `vec3 ta = texture2D(map, vMapUv).rgb, tb = texture2D(map, vMapUv * .137 + .31).rgb, tc = texture2D(map, vMapUv * .031 + .7).rgb;
          vec3 ub = clamp(tb / max(uMoy, vec3(.02)), .4, 1.9), uc = clamp(tc / max(uMoy, vec3(.02)), .4, 1.9);
          diffuseColor.rgb *= mix(ta, uMoy, smoothstep(30., 160., vViewPosition.z) * .55) * mix(vec3(1.), ub, .75) * mix(vec3(1.), uc, .85);`);
    };
    const bordMat = new THREE.MeshStandardMaterial({ roughness: .8 });
    const loin = [6.75, 8, 10, 14, 20, 29, 42, 62, 95, 150, 260, 520];
    rubans = {
      route: new Ruban([-BORD, -3, 0, 3, BORD], routeMat),
      bordG: new Ruban([-BORD - .85, -BORD], bordMat), bordD: new Ruban([BORD, BORD + .85], bordMat),
      solG: new Ruban(loin.map(v => -v).reverse(), solMat, true), solD: new Ruban(loin, solMat, true),
    };

    /* décor */
    const feuillage = (c, plus = {}) => new THREE.MeshStandardMaterial({ map: texture(c, false), alphaTest: .4, roughness: 1, shadowSide: THREE.DoubleSide, envMapIntensity: .4, ...plus });
    const auVent = m => {                   // les feuillages ondulent, plus fort pendant l'orage
      m.customProgramCacheKey = () => 'vent';
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, ventU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT, uV; varying vec3 vTeinte;').replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          { float ph = instanceMatrix[3].x * .35 + instanceMatrix[0].x * 5.; transformed.x += (sin(uT * 1.7 + ph) + .5 * sin(uT * 4.1 + ph * 2.)) * .016 * uV * position.y * position.y;
            float t = fract(length(instanceMatrix[1].xyz) * 37.7); vTeinte = mix(vec3(.84, .93, .9), vec3(1.16, 1.06, .92), t) * (.9 + .2 * fract(t * 7.3)); }
          #else
          vTeinte = vec3(1.);
          #endif`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTeinte;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTeinte;')
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          { float contre = max(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.);
            reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.08, 1.1, .6) * directionalLights[0].color * (.035 + .2 * contre * contre * contre); }
          #endif`);
      };
      return m;
    };
    const croix = plansCroises(3);
    const roche = (graine, finesse = 4) => {       // bloc taillé par des plans au hasard, puis érodé
      const al = alea(graine * 131 + 7), plans = Array.from({ length: 16 }, () => [new V3(al() - .5, al() * .9 - .35, al() - .5).normalize(), .3 + al() * .13]);
      let g = new THREE.IcosahedronGeometry(.5, finesse); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = THREE.BufferGeometryUtils.mergeVertices(g, 1e-4);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = new V3().fromBufferAttribute(p, i);
        for (const [n, d] of plans) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * .9); }
        const k = 1.06 + .22 * (fractal(v.x * 3.1 + v.y * 2 + 9 + graine, v.z * 3.1 - v.y * 2 + 9, 512, 3) - .5);
        p.setXYZ(i, v.x * k * 1.25, Math.max(-.08, v.y * k + .22), v.z * k * 1.25);
      }
      g.computeVertexNormals(); return g;
    };
    const geoCactus = fin => {
      const t = new Tas(), capsule = (ray, lon) => {
        const g = new THREE.CapsuleGeometry(ray, lon, fin ? 4 : 6, fin ? 44 : 12); if (!fin) return g;
        const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = .86 + .2 * Math.abs(Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 5.5)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
        g.computeVertexNormals(); return g;
      };
      t.ajouter(capsule(.13, 1.7), 0, .92, 0);
      for (const [s, y, h] of [[-1, .85, .6], [1, 1.1, .45]]) t.ajouter(capsule(.085, .36), s * .27, y, 0, 0, 0, Math.PI / 2).ajouter(capsule(.085, h), s * .47, y + h / 2, 0);
      return t.fin();
    };
    const poteau = new Tas(), tete = new Tas();
    poteau.ajouter(new THREE.CylinderGeometry(.06, .1, 7, 10), 0, 3.5, 0).boite(2.3, .08, .1, 1.1, 6.95, 0, 0, 0, .06);
    tete.boite(.7, .07, .24, 2.05, 6.98, 0);
    const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
    const pierre = c => detailler(new THREE.MeshStandardMaterial({ color: c, roughness: .95 }), { ech: 1.7, relief: .09, strates: .9 });
    const chair = () => detailler(new THREE.MeshStandardMaterial({ color: '#4b5f38', roughness: .85 }), { ech: 7, relief: .006, etire: 3, contraste: .8 });
    const additif = (c, k, o) => new THREE.MeshBasicMaterial({ map: halo, color: new THREE.Color(c).multiplyScalar(k), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const plat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const neon = c => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.6) });
    const cloture = new Tas().boite(.12, 1.25, .12, 0, .5, 0).boite(.05, .13, 3.1, .06, .9, -1.53).boite(.05, .13, 3.1, .06, .5, -1.53);
    const murs = new Tas().boite(9, 3.6, 7, 0, 1.5, 0).boite(.8, 1.6, .8, 2.6, 6, 1), toits = new Tas(), fenetres = new Tas(), pente = .62;
    for (const s of [-1, 1]) toits.boite(10, .22, 4.9, 0, 4.55, s * 1.95, s * pente);
    for (const s of [-1, 1]) for (let k = 0; k < 7; k++) murs.boite(.3, .42, 6.4 - k * .92, s * 4.35, 3.5 + k * .36, 0);       // pignons
    for (const s of [-1, 1]) { for (const x of [-2.9, 0, 2.9]) fenetres.boite(1.15, 1.25, .06, x, 1.7, s * 3.52); for (const q of [-1.6, 1.6]) fenetres.boite(.06, 1.25, 1.1, s * 4.52, 1.7, q); }
    lots = {
      sapin: new Lot(croix, auVent(feuillage(canevas(512, 512, peindreSapin(false)))), 1400),
      sapinNeige: new Lot(croix, auVent(feuillage(canevas(512, 512, peindreSapin(true)))), 1400),
      arbre: new Lot(croix, auVent(feuillage(canevas(512, 512, peindreFeuillu(21, [86, 104, 48], '#4a3b2c')))), 900),
      arbre1: new Lot(croix, auVent(feuillage(canevas(512, 512, peindreFeuillu(37, [118, 126, 62], '#c9c4b6', .62)))), 900),
      arbre2: new Lot(croix, auVent(feuillage(canevas(512, 512, peindreFeuillu(53, [66, 86, 42], '#3d3126', .85)))), 900),
      fleur: new Lot(plansCroises(2), auVent(feuillage(canevas(256, 256, peindreFleurs))), 700, false),
      cloture: new Lot(cloture.fin(), new THREE.MeshStandardMaterial({ color: '#7d6a55', roughness: .95 }), 420),
      foin: new Lot(new THREE.CylinderGeometry(.75, .75, 1.2, 20).rotateZ(Math.PI / 2).translate(0, .7, 0), new THREE.MeshStandardMaterial({ color: '#c2a35a', roughness: 1 }), 80),
      murs: new Lot(murs.fin(), new THREE.MeshStandardMaterial({ roughness: .95 }), 60), toits: new Lot(toits.fin(), new THREE.MeshStandardMaterial({ roughness: .9 }), 60),
      fenetres: new Lot(fenetres.fin(), new THREE.MeshStandardMaterial({ color: '#2a3038', emissive: '#ffc779', emissiveIntensity: 0, roughness: .25 }), 60, false),
      mesa: new Lot(geoMesa(), detailler(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { ech: .11, relief: 2.6, strates: .16, etire: 1.6, brume: .62 }), 60, false),
      neon0: new Lot(cube, neon('#ff3d8b'), 60, false), neon1: new Lot(cube, neon('#35d6ff'), 60, false), neon2: new Lot(cube, neon('#7dff5a'), 60, false),
      reflet: new Lot(plat, additif('#ff2414', 1, .2), 20, false),
      buisson: new Lot(croix, auVent(feuillage(canevas(512, 300, peindreBuisson))), 700),
      touffe: new Lot(plansCroises(2), auVent(feuillage(canevas(256, 256, peindreTouffe))), 3800, false),
      rocher: new Lot(roche(1), pierre('#9a6a48'), 400), rocherNeige: new Lot(roche(4), pierre('#a9b2bd'), 400),
      rocherV: new Lot(roche(1, 10), pierre('#9a6a48'), 420), rocherNeigeV: new Lot(roche(4, 10), pierre('#a9b2bd'), 420),
      caillou: new Lot(roche(7, 1), new THREE.MeshStandardMaterial({ roughness: .95 }), 1100),
      cactus: new Lot(geoCactus(false), chair(), 400), cactusV: new Lot(geoCactus(true), chair(), 420),
      flecheD: new Lot(plansCroises(1), feuillage(canevas(200, 190, peindrePanneau(1))), 80),
      flecheG: new Lot(plansCroises(1), feuillage(canevas(200, 190, peindrePanneau(-1))), 80),
      poteau: new Lot(poteau.fin(), new THREE.MeshStandardMaterial({ color: '#6d747e', roughness: .5, metalness: .6 }), 100, false),
      tete: new Lot(tete.fin(), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(7) }), 100, false),
      phare: new Lot(plat, additif('#fff0d0', 1, .3), 20, false),
      ...lotsCombat(plat, cube, halo),
      gomme: new Lot(plat, new THREE.MeshBasicMaterial({ color: '#08080a', transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 430, false),
      flaque: new Lot(plat, additif('#ffb765', 1, .3), 100, false),
    };
    const volume = (sapin, graine, coul, ecorce, neigeux, forme) => new Lot(geoArbre(sapin, graine, forme), auVent(feuillage(canevas(1024, 768, peindreBranche(sapin, coul, ecorce, neigeux)), { vertexColors: true })), 420);
    lots.arbreV = volume(false, 5, [98, 118, 54], '#5e4f42', false, { lobes: 11, large: .46, bas: .3, tronc: .036, amas: 380, feuilles: .08 });
    lots.arbre1V = volume(false, 9, [104, 124, 58], '#cfcabd', false, { lobes: 9, large: .33, bas: .24, tronc: .02, amas: 300, feuilles: .066 });
    lots.arbre2V = volume(false, 14, [78, 102, 48], '#54463a', false, { lobes: 10, large: .42, bas: .22, tronc: .032, amas: 360, feuilles: .078 });
    lots.sapinV = volume(true, 23, [78, 106, 62], '#5a4636'); lots.sapinNeigeV = volume(true, 23, [80, 102, 82], '#5a4636', true);
    for (const [nom, c] of [['arbre', '#53642d'], ['arbre1', '#55652d'], ['arbre2', '#425728'], ['sapin', '#33472a'], ['sapinNeige', '#96a5a4']]) photographier(nom, c);
    lots.touffe.m.receiveShadow = true;
    for (const [i, mur] of [[1, '#4b4f5c'], [2, '#5c4c48'], [3, '#38414f']]) {
      const [a, b] = facade(i * 13, mur);
      lots['immeuble' + i] = new Lot(cube, new THREE.MeshStandardMaterial({ map: texture(a), emissiveMap: texture(b), emissive: '#fff', emissiveIntensity: .75, roughness: .7 }), 260, false);
    }

    /* portique et ligne de départ */
    const metal = new THREE.MeshStandardMaterial({ color: '#c4c8ce', roughness: .4, metalness: .7 }), t = new Tas();
    for (const s of [-1, 1]) for (const dz of [-.35, .35]) t.boite(.14, 6, .14, s * 7.5, 3, dz);
    for (const s of [-1, 1]) for (let y = .5; y < 6; y += .9) t.boite(.07, .07, .8, s * 7.5, y, 0, .7);
    t.boite(15.1, .14, .9, 0, 6, 0).boite(15.1, .14, .9, 0, 4.7, 0);
    const banniere = new THREE.Mesh(new THREE.BoxGeometry(14.4, 1.15, .5), new THREE.MeshStandardMaterial({
      roughness: .6, emissive: '#fff', emissiveIntensity: .25, map: texture(canevas(1600, 128, (g, l, h) => {
        g.fillStyle = '#10151d'; g.fillRect(0, 0, l, h);
        for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#f2f2ee' : '#10151d'; g.fillRect(x * 32, y * 32, 32, 32); g.fillRect(l - 32 - x * 32, y * 32, 32, 32); }
        g.fillStyle = '#fff'; g.font = '800 92px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ARRIVÉE', l / 2, h / 2 + 6);
      }), false),
    }));
    banniere.material.emissiveMap = banniere.material.map; banniere.position.y = 5.35;
    const struct = new THREE.Mesh(t.fin(), metal); struct.castShadow = banniere.castShadow = true;
    depart = new THREE.Group(); depart.add(struct, banniere);
    ligne = new THREE.Mesh(new THREE.PlaneGeometry(BORD * 2 * .96, 1.8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({
      roughness: .7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, map: texture(canevas(640, 96, g => { for (let x = 0; x < 20; x++) for (let y = 0; y < 3; y++) { g.fillStyle = (x + y) % 2 ? '#e9e8e2' : '#1a1b1e'; g.fillRect(x * 32, y * 32, 32, 32); } }), false),
    }));
    ligne.receiveShadow = true;
    scene.add(depart, ligne);

    /* neige qui tombe et poussière */
    neige = new Float32Array(2600 * 3); for (let i = 0; i < neige.length; i++) neige[i] = al();
    flocons = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(neige.length), 3)),
      new THREE.PointsMaterial({ map: halo, size: .075, transparent: true, opacity: .9, depthWrite: false, fog: false }));
    flocons.frustumCulled = false; scene.add(flocons);
    poussieres = creerPoussieres();
    gouttes = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(2600 * 6), 3).setUsage(THREE.DynamicDrawUsage)),
      new THREE.LineBasicMaterial({ color: '#c3ced9', transparent: true, opacity: .2, depthWrite: false, fog: false }));
    gouttes.frustumCulled = false; scene.add(gouttes);
    foudre = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color('#cdd8ff').multiplyScalar(14), side: THREE.DoubleSide, fog: false, transparent: true, depthWrite: false }));
    foudre.visible = false; foudre.frustumCulled = false; cielGroupe.add(foudre);
    gyro = new THREE.PointLight('#2050ff', 0, 40, 1.6); scene.add(gyro);
    miroir = { cible: new THREE.WebGLRenderTarget(640, 160, { type: THREE.HalfFloatType, samples: 4 }), cam: new THREE.PerspectiveCamera(22, 4, .3, 3200), rect: null };
    creerDebris();

    /* vitrine du garage */
    vitrine = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(22, 1.6, .1, 50), v: null };
    vitrine.cam.position.set(0, 2.1, 9.4); vitrine.cam.lookAt(0, .62, 0);
    const spot = new THREE.DirectionalLight('#fff', 3.2); spot.position.set(3, 6, 5);
    vitrine.scene.add(spot, new THREE.HemisphereLight('#dfe9ff', '#555', 1.4));
    creerFinition();
  }

  /* =================================================================
     E. POUSSIÈRE ET FUMÉE
     ================================================================= */
  /* Quatre volutes : densité dans l'alpha, relief dans rouge et vert */
  function textureVolutes() {
    const n = 192, l = n * 2, d = new Uint8Array(l * l * 4), h = new Float32Array(n * n);
    for (let q = 0; q < 4; q++) {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n * 2 - 1, v = y / n * 2 - 1, k = fractal(u * 1.6 + 20 + q * 9, v * 1.6 + 20, 512, 5), w = fractal(u * 3 + 50 + k * 2, v * 3 + 50 + q * 7, 512, 4);
        h[y * n + x] = borne((1 - Math.hypot(u, v) * 1.06) * 1.25 + (k - .5) * 1.5 + (w - .5) * .8, 0, 1) * lisse(1, .72, Math.hypot(u, v));
      }
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const H0 = (a, b) => h[borne(b, 0, n - 1) * n + borne(a, 0, n - 1)], i = ((y + (q >> 1) * n) * l + x + (q & 1) * n) * 4;
        d[i] = borne(128 + (H0(x - 3, y) - H0(x + 3, y)) * 420, 0, 255); d[i + 1] = borne(128 + (H0(x, y - 3) - H0(x, y + 3)) * 420, 0, 255); d[i + 2] = 255; d[i + 3] = h[y * n + x] * 255;
      }
    }
    const t = new THREE.DataTexture(d, l, l); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  }

  function creerPoussieres() {
    const N = 1100, g = new THREE.BufferGeometry(), liste = [];
    const pos = new Float32Array(N * 3), inf = new Float32Array(N * 4), col = new Float32Array(N * 3), genre = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('inf', new THREE.BufferAttribute(inf, 4)); g.setAttribute('coul', new THREE.BufferAttribute(col, 3)); g.setAttribute('genre', new THREE.BufferAttribute(genre, 1));
    const vec = () => ({ value: new V3() });
    // genre 0 : étincelle ou goutte ; 1 : fumée, éclairée par la scène ; 2 : flamme
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: texture(canevas(64, 64, peindreHalo), false) }, vol: { value: textureVolutes() }, h: { value: 1 }, uAmb: vec(), uSol: vec(), uDir: vec(), uPh: vec(), uPd: vec(), uPc: vec(), uAr: vec(), uRouge: { value: 0 } },
      vertexShader: `attribute vec4 inf; attribute vec3 coul; attribute float genre; varying vec4 o; varying vec3 c, ajout; varying float ge; uniform float h, uRouge; uniform vec3 uPh, uPd, uPc, uAr;
        void main(){ c = coul; ge = genre; o = inf; vec4 p = modelViewMatrix * vec4(position, 1.); ajout = vec3(0.);
          if (genre > .5) { o.y *= smoothstep(1.2, 5., -p.z); vec3 q = p.xyz - uPh; float z = dot(q, uPd); ajout = uPc * smoothstep(.86, .98, z / (length(q) + .001)) / (1. + z * z * .012);
            vec3 b = p.xyz - uAr; ajout += vec3(1., .05, .02) * uRouge * exp(-dot(b, b) * .55); }
          gl_PointSize = min(720., inf.x * h / max(.5, -p.z)); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform sampler2D t, vol; uniform vec3 uAmb, uSol, uDir; varying vec4 o; varying vec3 c, ajout; varying float ge;
        void main(){ vec3 k = c; float a;
          if (ge < .5) a = texture2D(t, gl_PointCoord).a * o.y;
          else { float an = o.z * 6.2832 + (fract(o.z * 7.) - .5) * o.w * 1.6, C = cos(an), S = sin(an); vec2 q = vec2(gl_PointCoord.x - .5, .5 - gl_PointCoord.y), e = vec2(C * q.x + S * q.y, C * q.y - S * q.x);
            if (max(abs(e.x), abs(e.y)) > .49) discard;
            vec4 v = texture2D(vol, (e + .5 + vec2(mod(floor(o.z * 40.), 2.), mod(floor(o.z * 80.), 2.))) * .5);
            a = smoothstep(o.w * .4, o.w * .4 + .75, v.a) * o.y;
            if (ge < 1.5) { vec2 n2 = v.rg * 2. - 1.; vec3 n = normalize(vec3(C * n2.x - S * n2.y, S * n2.x + C * n2.y, .75)); float w = max(0., dot(n, uDir) * .6 + .4); k = c * (uAmb * (.8 + .2 * n.y) + uSol * w + ajout); } else k *= .5 + v.a; }
          if (a < .004) discard; gl_FragColor = vec4(k, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    let suivant = 0;
    return {
      emettre(d, x, c, taille, vie, plus) {
        const p = { d, x, y: .15, vx: (Math.random() - .5) * 1.6, vy: .5 + Math.random() * 1.2, c, taille, vie, age: 0, vd: 0, poids: 0, alpha: .42, gros: 1.8, g: Math.random(), ...plus };
        p.genre = p.poids || taille < .2 ? 0 : c[0] > 1.5 ? 2 : 1; liste[suivant] = p; suivant = (suivant + 1) % N;
      },
      vider() { liste.length = 0; suivant = 0; },
      /* La fumée prend la lumière du ciel, du soleil, des phares et des feux arrière */
      eclairer() {
        const q = m.uniforms, inv = cam.matrixWorldInverse, sombre = amb.nuit || amb.sombre, a = vJoueur.g.rotation.y, f = vJoueur.g.position;
        const v = (u, c, k) => u.value.set(c.r, c.g, c.b).multiplyScalar(k);
        v(q.uAmb, ambiant.color, ambiant.intensity * (amb.neige ? .5 : .36) + (amb.pluie && !amb.nuit ? .14 : .03) + eclair * .8); v(q.uSol, soleil.color, soleil.intensity * .22); if (!amb.nuit) q.uSol.value.lerp(new V3().setScalar(q.uSol.value.y), .55);
        if (amb.nuit) { q.uAmb.value.x += .05; q.uAmb.value.y += .025; }
        q.uDir.value.copy(soleilDir).transformDirection(inv);
        q.uPh.value.set(f.x - Math.sin(a) * 1.6, f.y + .7, f.z - Math.cos(a) * 1.6).applyMatrix4(inv); q.uPd.value.set(-Math.sin(a), 0, -Math.cos(a)).transformDirection(inv); q.uPc.value.set(1.5, 1.3, 1).multiplyScalar(sombre ? 1 : 0);
        q.uAr.value.set(f.x + Math.sin(a) * 2.4, f.y + .7, f.z + Math.cos(a) * 2.4).applyMatrix4(inv); q.uRouge.value = (joueur.frein ? .6 : .14) * (sombre ? 1 : .15);
      },
      maj(dt, dCam) {
        m.uniforms.h.value = H * echelle;
        for (let i = 0; i < N; i++) {
          const p = liste[i];
          if (!p || (p.age += dt) > p.vie) { inf[i * 4 + 1] = 0; inf[i * 4] = 0; continue; }
          p.x += p.vx * dt; p.d += p.vd * dt / M; p.vy -= p.poids * dt; p.y += p.vy * dt; p.vy *= .98; if (p.poids && p.y < .02) { p.y = .02; p.vy *= -.4; }
          const s = (p.d - dCam) * M, v = placer(s, p.x), t = p.age / p.vie, fum = p.genre > 0, tail = p.taille * (.5 + t * p.gros) * (fum ? 1.35 : 1);
          pos[i * 3] = v.x; pos[i * 3 + 1] = v.y + (p.poids ? p.y : Math.max(p.y, tail * .4)); pos[i * 3 + 2] = v.z;
          inf[i * 4] = tail; inf[i * 4 + 1] = s < .8 ? 0 : (1 - t) * p.alpha * (fum ? Math.min(1, t * 7) * 1.25 : 1); inf[i * 4 + 2] = p.g; inf[i * 4 + 3] = t; genre[i] = p.genre;
          col.set(p.c, i * 3);
        }
        for (const a of Object.values(g.attributes)) a.needsUpdate = true;
      },
    };
  }

  /* =================================================================
     E bis. CHOCS : débris, étincelles, fumée du moteur, traces de pneus
     ================================================================= */
  const debris = { liste: [], n: 0, max: 140, mesh: null }, gomme = { liste: [], n: 0, max: 420 };
  const VERRE = new THREE.Color('#b9cfdc'), PLASTIQUE = new THREE.Color('#121315');

  function creerDebris() {
    const g = new THREE.IcosahedronGeometry(.5, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * .22);
    g.computeVertexNormals();
    debris.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: .4, metalness: .3, flatShading: true }), debris.max);
    debris.mesh.setColorAt(0, VERRE); debris.mesh.frustumCulled = false; debris.mesh.castShadow = true; debris.mesh.count = 0;
    scene.add(debris.mesh);
  }

  /* Appelée par game.js à chaque choc */
  function impact(o, zone, force, cote) {
    const v = o === joueur ? vJoueur : o.police ? vPolice[policiers.indexOf(o)] : vRivaux[rivaux.indexOf(o)];
    if (!v || force < .02 || Math.abs(o.d - joueur.d) * M > 150) return;
    const dz = zone === 'av' ? 2 : zone === 'ar' ? -2 : 0, dx = zone === 'g' ? -.95 : zone === 'd' ? .95 : cote * .4;
    const d = o.d + dz / M, x = o.x * BORD + dx, vit = o.v * M, h = Math.random;
    for (let i = 0; i < 8 + force * 45; i++) poussieres.emettre(d, x + (h() - .5) * .5, [9, 4.6, 1.3], .05 + h() * .05, .25 + h() * .55,
      { y: .3 + h() * .5, vx: (h() - .5) * 9 + dx * 3, vy: 1 + h() * 5, vd: vit * (.5 + h() * .45), poids: 11, alpha: 1, gros: .2 });
    if (force < .1) return;
    for (let i = 0; i < 4 + force * 26; i++) {
      const sorte = h(), t = sorte < .4 ? .05 + h() * .07 : .1 + h() * .26;
      debris.liste[debris.n] = { d, x: x + (h() - .5) * .9, y: .4 + h() * .6, vd: vit * (.35 + h() * .6), vx: (h() - .5) * 7 + dx * 2, vy: 1.5 + h() * 5, a: h() * 6, b: h() * 6, va: (h() - .5) * 22, t, c: sorte < .4 ? VERRE : sorte < .72 ? v.couleur : PLASTIQUE, age: 0 };
      debris.n = (debris.n + 1) % debris.max;
    }
    for (let i = 0; i < force * 14; i++) poussieres.emettre(d, x, [.5, .5, .5], .8 + h(), .6 + h() * .7, { y: .4, vd: vit * .5 });
  }

  const mD = new THREE.Matrix4(), qD = new THREE.Quaternion(), eD = new THREE.Euler(), pD = new V3(), sD = new V3();
  function majDebris(dt, dCam) {
    const m = debris.mesh; let n = 0;
    for (const p of debris.liste) {
      if (!p || (p.age += dt) > 14) continue;
      if (p.y > .03 || Math.abs(p.vy) > .4) { p.vy -= 12 * dt; p.y += p.vy * dt; p.a += p.va * dt; p.b += p.va * .7 * dt; }
      if (p.y < .03) { p.y = .03; p.vy *= -.35; p.va *= .55; p.vd *= .6; p.vx *= .6; if (Math.abs(p.vy) < .5) { p.vy = 0; p.b = 0; } }
      p.vd *= 1 - dt * .8; p.x += p.vx * dt; p.d += p.vd * dt / M; p.vx *= 1 - dt * .8;
      const s = (p.d - dCam) * M; if (s < .5 || s > 200) continue;
      const q = placer(s, p.x);
      m.setMatrixAt(n, mD.compose(pD.set(q.x, q.y + p.y, q.z), qD.setFromEuler(eD.set(p.b, p.a, p.b * .6)), sD.set(p.t, p.t, p.t * .7))); m.setColorAt(n++, p.c);
    }
    m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    // traces de pneus au sol
    for (const t of gomme.liste) { const s = (t.d - dCam) * M; if (s > -1 && s < 160) { const q = placer(s, t.x); q.y += .012; lots.gomme.mettre(q, -q.a + t.a, .24, 1, t.l); } }
  }

  function effetsVoiture(v, o, dt, s, vit) {
    if (!dt || etat !== 'course' || s > 130 || s < -2) return;
    if (Math.random() > dt * 60) return;            // autant de fumée à 144 images/s qu'à 60
    const h = Math.random, x = o.x * BORD;
    if (combat && etat === 'course' && dt && (o.detruit || o.pv < o.pvMax * .22) && h() < .75) poussieres.emettre(o.d + (h() * 1.4) / M, x + (h() - .5) * .8, h() < .5 ? [6, 2.2, .5] : [5, 1.1, .2], (o.detruit ? .7 : .35) + h() * .4, .25 + h() * .35, { y: .75, vy: 1.6 + h() * 1.5, vd: vit * .85, alpha: .7, gros: 1.4 });
    if (o.detruit && h() < .5) poussieres.emettre(o.d, x, [.06, .06, .06], 1 + h(), 1.6 + h(), { y: 1.2, vy: 2.2 + h(), alpha: .5, gros: 2.8 });
    // fumée du moteur abîmé, de plus en plus noire
    if (o.deg.av > .5 && h() < o.deg.av * .7) { const n = .42 - o.deg.av * .34; poussieres.emettre(o.d + 1.4 / M, x + (h() - .5) * .6, [n, n, n], .7 + h() * .5, .8 + h() * .7, { y: .95, vy: 1.2 + h(), vd: vit * .72, alpha: .4, gros: 2.6 }); }
    if (amb.pluie && vit > 8 && s > 3) for (const c of [-.7, .7]) if (h() < .7) poussieres.emettre(o.d - 1.9 / M, x + c, [.6, .65, .7], .6 + h() * .6, .3 + h() * .35, { vd: vit * .45, vy: .8 + h(), alpha: .17, gros: 3 });
    // poudreuse ou poussière soulevée par les roues
    if (!amb.pluie && (amb.neige || amb.sol === 'sable') && vit > 8 && h() < (amb.neige ? .8 : .3)) poussieres.emettre(o.d - 1.7 / M, x + (h() < .5 ? -.75 : .75), amb.neige ? [.95, .97, 1] : amb.poussiere, .5 + h() * .6, .4 + h() * .5, { vd: vit * .55, alpha: amb.neige ? .26 : .17, gros: 2.6 });
    const glisse = o.accident && !o.tonneau;
    if (glisse || (o.tonneau && o.saut < .25)) {
      for (const c of [-1, 1]) if (h() < .6) poussieres.emettre(o.d, x + c * .8, Math.abs(o.x) > 1.02 ? amb.poussiere : [.72, .72, .74], .6 + h() * .7, .6 + h() * .9, { vd: vit * .3, alpha: .3, gros: 2.4 });
      if (o.tonneau) poussieres.emettre(o.d, x, [9, 4.6, 1.3], .06, .5, { vx: (h() - .5) * 6, vy: 1 + h() * 3, vd: vit * .7, poids: 11, alpha: 1, gros: .2 });
    }
    // gomme laissée sur la route
    v.dGomme ??= o.d; if (Math.abs(o.d - v.dGomme) * M > 4) v.dGomme = o.d;
    if ((glisse || (o.frein && vit > 14)) && Math.abs(o.x) < 1) {
      const l = (o.d - v.dGomme) * M;
      if (l > .5) {
        const ec = .8 * Math.cos(o.vrille), an = 0;
        for (const c of [-1, 1]) { gomme.liste[gomme.n] = { d: o.d - (l / 2 + (glisse ? Math.sin(o.vrille) * c * .8 : 1.3)) / M, x: x + c * (Math.abs(ec) + .12), l: l * 1.15, a: an }; gomme.n = (gomme.n + 1) % gomme.max; }
        v.dGomme = o.d;
      }
    } else v.dGomme = o.d;
  }

  /* =================================================================
     E ter. PLUIE, ORAGE, POLICE, RÉTROVISEUR
     ================================================================= */
  function majMeteo(dt) {
    ventU.uT.value = horloge;
    if (amb.pluie) {
      const a = gouttes.geometry.attributes.position, t = a.array, n = Math.round(2600 * amb.pluie), d = joueur.d * M, v = joueur.v * M, bx = 30, by = 13, bz = 34, ch = horloge * 15, inc = .1 * amb.tempete;
      for (let i = 0; i < n; i++) {
        const k = i * 6, x = (mod(neige[i * 3], 1) - .5) * bx + cam.position.x, y = mod(neige[i * 3 + 1] - ch / by, 1) * by - 4 + cam.position.y, z = -mod(neige[i * 3 + 2] - d / bz, 1) * bz - 1.2;
        t[k] = x; t[k + 1] = y; t[k + 2] = z; t[k + 3] = x + inc * .5; t[k + 4] = y + .5; t[k + 5] = z - Math.min(1.1, v * .024);
      }
      gouttes.geometry.setDrawRange(0, n * 2); a.needsUpdate = true;
      if (dt) for (let i = 0; i < 9 * amb.pluie; i++) poussieres.emettre(joueur.d + (Math.random() * 26 - 4) / M, (Math.random() - .5) * 15, [.62, .68, .74], .07 + Math.random() * .08, .16, { y: .04, vx: 0, vy: .5, alpha: .55, gros: 2.5 });
    }
    eclair = Math.max(0, eclair - dt * 3.2);
    if (amb.eclairs && dt && (prochainEclair -= dt) <= 0) {
      prochainEclair = 3.5 + Math.random() * 8; eclair = 1; tracerFoudre();
      const loin = Math.random(); if (etat !== 'menu') son.tonnerre(1 - loin * .6, .25 + loin * 1.8);
    }
    const f = amb.eclairs ? eclair * (.55 + .45 * Math.sin(horloge * 70)) : 0;       // l'éclair scintille
    cielMat.uniforms.e.value = f; ambiant.intensity = amb.ambiant[2] * (1 + f * 3.5);
    foudre.visible = f > .06; foudre.material.opacity = Math.min(1, f * 1.6);
  }

  function tracerFoudre() {
    const p = [], a0 = cielGroupe.rotation.y * -1 + (Math.random() - .5) * 1.2, h = Math.random;
    const branche = (x, y, larg, fin, prof) => {
      while (y > fin) {
        const nx = x + (h() - .5) * 60, ny = y - 18 - h() * 30;
        p.push([x, y, nx, ny, larg]); if (prof < 2 && h() < .22) branche(nx, ny, larg * .5, ny - 60 - h() * 120, prof + 1);
        x = nx; y = ny;
      }
    };
    branche(0, 420, 3.2, 0, 0);
    const pos = [], cx = -Math.sin(-a0) * 900, cz = -Math.cos(a0) * 900, ux = Math.cos(a0), uz = Math.sin(a0);
    for (const [x1, y1, x2, y2, l] of p) {
      const P = (x, y) => [cx + ux * x, y, cz + uz * x], A = P(x1 - l, y1), Bb = P(x1 + l, y1), C = P(x2 - l, y2), Dd = P(x2 + l, y2);
      pos.push(...A, ...Bb, ...C, ...Bb, ...Dd, ...C);
    }
    foudre.geometry.dispose(); foudre.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  }

  function creerPolice() {
    const v = creerVoiture(0, '#f0f2f4', 'Police', 'POLICE', 'police'), vrais = ['gyroR', 'gyroB'].map(n => v.caisse.getObjectByName(n));
    if (vrais[0]) { v.gyros = vrais; scene.add(v.g); return v; }
    const y = interpoler(MODELES[0].cabine, .36)[2];
    const t = new Tas().boite(1.16, .05, .24, 0, y + .035, .36), socle = new THREE.Mesh(t.fin(), new THREE.MeshStandardMaterial({ color: '#15171b', roughness: .5 }));
    v.gyros = [['#ff1a1a', -1], ['#1f4dff', 1]].map(([c, s]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(.48, .11, .2), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .2, roughness: .2 }));
      m.position.set(s * .3, y + .11, .36); v.caisse.add(m); return m;
    });
    v.caisse.add(socle); scene.add(v.g);
    return v;
  }

  function majPolice3d(dCam, dt) {
    while (vPolice.length < policiers.length) vPolice.push(creerPolice());
    let proche = null;
    vPolice.forEach((v, i) => {
      const o = policiers[i];
      if (!o || o.mode === 'absent') { v.g.visible = false; return; }
      placerVoiture(v, o, dCam, dt, o.frein);
      const actif = o.mode === 'poursuite', p = horloge * 5.5 + i * .4, a = actif && p % 1 < .5, b = actif && p % 1 >= .5;
      v.gyros[0].material.emissiveIntensity = a ? 9 : .2; v.gyros[1].material.emissiveIntensity = b ? 12 : .2;
      if (actif && v.g.visible && (!proche || Math.abs(o.d - joueur.d) < Math.abs(proche.o.d - joueur.d))) proche = { o, v, a };
    });
    gyro.intensity = proche ? (amb.sombre || amb.nuit ? 110 : 22) : 0;
    if (proche) { gyro.color.set(proche.a ? '#ff2020' : '#2050ff'); gyro.position.copy(proche.v.g.position); gyro.position.y += 2.1; }
  }

  function dessinerMiroir() {
    const actif = (etat === 'course' || etat === 'decompte') && (!!qualite || policiers.some(p => p.mode === 'poursuite')), cadre = $('miroir');
    if (cadre.hidden === actif) cadre.hidden = !actif;
    if (!actif || !miroir.rect) return;
    const p = vJoueur.g.position, c = miroir.cam, v = placer(-14, joueur.x * BORD), [x, y, w, h] = miroir.rect;
    c.position.set(p.x, p.y + 1.55, p.z + 1.2); c.lookAt(v.x, v.y + .7, v.z);
    vJoueur.g.visible = false; gouttes.visible = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(miroir.cible); r.render(scene, c);
    vJoueur.g.visible = true; gouttes.visible = !!amb.pluie; r.shadowMap.autoUpdate = true;
    fin.miroir.uniforms.t.value = miroir.cible.texture;
    r.setRenderTarget(null); r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true);
    fin.quad.material = fin.miroir; r.render(fin.scene, fin.cam);
    r.setScissorTest(false); r.setViewport(0, 0, toile.width, toile.height);
  }

  /* =================================================================
     F. FINITION : lueur des lumières, flou de vitesse, vignettage
     ================================================================= */
  let fin;
  function creerFinition() {
    const cible = (n, plus) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: n, ...plus });
    const passe = (uniforms, code) => new THREE.ShaderMaterial({
      uniforms, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'varying vec2 v;\n' + code,
    });
    const u = o => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));
    fin = {
      image: cible(true, { samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }),
      ao: cible(false), ao2: cible(false), refl: cible(false), rayons: cible(false), a: cible(false), b: cible(false),
      cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene: new THREE.Scene(), quad: new THREE.Mesh(new THREE.PlaneGeometry(2, 2)),
      clair: passe(u({ t: null, p: new THREE.Vector2() }), `uniform sampler2D t; uniform vec2 p;
        void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i / 2) * 2. - 1., mod(float(i), 2.) * 2. - 1.); c += min(texture2D(t, v + o * p).rgb, vec3(12.)); }
        c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.05, 2.2, l), 1.); }`),
      flou: passe(u({ t: null, d: new THREE.Vector2() }), `uniform sampler2D t; uniform vec2 d;
        void main(){ vec3 c = texture2D(t, v).rgb * .2; for (int i = 1; i < 6; i++) { float w = .16 * exp(-float(i * i) * .1); vec2 o = d * (float(i) * 1.6); c += (texture2D(t, v + o).rgb + texture2D(t, v - o).rgb) * w; } gl_FragColor = vec4(c, 1.); }`),
      sortie: passe(u({ t: null, b: null, f: 0, eau: 0, tps: 0, asp: 1.6 }), `uniform sampler2D t, b; uniform float f, eau, tps, asp;
        float hh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.54); }
        vec2 goutte(vec2 w, float n, float k){ w *= n; float col = floor(w.x); w.y += tps * k * (.3 + hh(vec2(col, n))) + hh(vec2(col, 3.)) * 9.; vec2 id = vec2(col, floor(w.y)), g = fract(w) - .5;
          float a = hh(id + n); if (a > eau * .16) return vec2(0.); g -= (vec2(hh(id + 5.), hh(id + 9.)) - .5) * .5; g.y *= .75; float d = length(g), ray = .07 + .13 * hh(id + 2.);
          return -g * (1. - smoothstep(ray * .35, ray, d)) * 1.5 / n; }
        void main(){ vec2 v = v; if (eau > 0.) { vec2 w = vec2(v.x * asp, v.y); v += goutte(w, 7., .35) + goutte(w + 3.7, 15., .12); v = clamp(v, .001, .999); }
        vec2 q = v - vec2(.5, .5); float r = length(q); vec3 c = vec3(0.); float k = f * smoothstep(.22, .75, r);
        for (int i = 0; i < 10; i++) c += min(texture2D(t, v - q * k * (float(i) / 9.)).rgb, vec3(40.)); c *= .1;
        c += texture2D(b, v).rgb * .5; c = max(vec3(0.), mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.1)); c *= 1. - smoothstep(.45, 1., r) * .34; gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`),
    };
    const ESPACE = `uniform sampler2D z; uniform vec2 tf; uniform vec2 px;
      float prof(vec2 q){ float d = textureLod(z, q, 0.).r * 2. - 1.; return 2. * .25 * 3200. / (3200.25 - d * 3199.75); }
      vec3 lieu(vec2 q){ float d = prof(q); return vec3((q * 2. - 1.) * tf * d, -d); }
      float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;
    const esp = () => ({ z: null, tf: new THREE.Vector2(), px: new THREE.Vector2() });
    /* ombrage ambiant : assombrit les creux et le dessous des voitures */
    fin.passeAo = passe(u(esp()), ESPACE + `
      void main(){ vec3 p = lieu(v); if (-p.z > 140.) { gl_FragColor = vec4(1.); return; }
        vec3 a = lieu(v + vec2(px.x, 0.)) - p, b = p - lieu(v - vec2(px.x, 0.)), c = lieu(v + vec2(0., px.y)) - p, d = p - lieu(v - vec2(0., px.y));
        vec3 n = normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d));
        float R = 1.1, ph = grain(gl_FragCoord.xy) * 6.2832, o = 0.; vec2 e = min(vec2(R) / (tf * 2. * -p.z), vec2(.18));
        for (int i = 0; i < 14; i++) { float t = (float(i) + .5) / 14., g = ph + float(i) * 2.39996; vec3 q = lieu(v + vec2(cos(g), sin(g)) * e * t) - p; float l = length(q);
          o += max(0., dot(n, q) / (l + .001) - .1) * smoothstep(R * 1.4, R * .3, l); }
        gl_FragColor = vec4(vec3(clamp(1. - o / 14. * 2.3, 0., 1.)), 1.); }`);
    fin.passeAoFlou = passe(u({ ...esp(), t: null }), ESPACE + `uniform sampler2D t;
      void main(){ float d = prof(v), s = 0., k = 0.; for (int x = -2; x < 3; x++) for (int y = -2; y < 3; y++) { vec2 q = v + vec2(float(x), float(y)) * px; float w = exp(-abs(prof(q) - d) * 3. / max(1., d * .1)); s += textureLod(t, q, 0.).r * w; k += w; } gl_FragColor = vec4(vec3(s / k), 1.); }`);
    /* reflets réels de la scène dans la route */
    fin.passeRefl = passe(u({ ...esp(), t: null, tps: 0, ride: 0 }), ESPACE + `uniform sampler2D t; uniform float tps, ride;
      void main(){ vec4 c0 = textureLod(t, v, 0.); float force = 1. - c0.a; if (force < .02) { gl_FragColor = vec4(0.); return; }
        vec3 p = lieu(v), n = normalize(cross(lieu(v + vec2(px.x * 2., 0.)) - lieu(v - vec2(px.x * 2., 0.)), lieu(v + vec2(0., px.y * 2.)) - lieu(v - vec2(0., px.y * 2.))));
        float g = grain(gl_FragCoord.xy); n = normalize(n + vec3((g - .5) * .016 + ride * .010 * sin(p.x * 13. + tps * 9.), 0., (grain(gl_FragCoord.yx + 7.) - .5) * .016 + ride * .010 * sin(p.z * 9. - tps * 11.)));
        vec3 r = reflect(normalize(p), n), q = p; float pas = .16 + -p.z * .012; q += r * pas * (.4 + g); vec2 w = v; float ok = 0.;
        for (int i = 0; i < 44; i++) { q += r * pas; pas *= 1.085; if (q.z > -.3) break; w = q.xy / (-q.z * tf) * .5 + .5; if (w.x < 0. || w.x > 1. || w.y < 0. || w.y > 1.) break;
          float d = -q.z - prof(w); if (d > 0. && d < pas * 2.2 + .35) { vec3 a = q - r * pas, b = q; for (int k = 0; k < 5; k++) { vec3 m = (a + b) * .5; vec2 y = m.xy / (-m.z * tf) * .5 + .5; if (-m.z > prof(y)) b = m; else a = m; w = y; } ok = 1.; break; } }
        if (ok < .5 && r.z < 0.) { w = r.xy / (-r.z * tf) * .5 + .5; if (w.x > 0. && w.x < 1. && w.y > .5 && w.y < 1. && prof(w) > 400.) ok = .85; }
        vec2 e = smoothstep(vec2(0.), vec2(.1, .06), w) * (1. - smoothstep(vec2(.9, .92), vec2(1.), w));
        gl_FragColor = vec4(min(textureLod(t, w, 0.).rgb, vec3(14.)), ok * e.x * e.y); }`);
    /* rayons du soleil à travers les arbres */
    fin.passeRayons = passe(u({ ...esp(), s: new THREE.Vector3() }), ESPACE + `uniform vec3 s;
      void main(){ vec2 q = v, d = (s.xy - v) / 28. * .85; float o = 0., k = 1.; q += d * grain(gl_FragCoord.xy); for (int i = 0; i < 28; i++) { if (q.x > 0. && q.x < 1. && q.y < 1. && q.y > 0.) o += step(900., prof(q)) * k; k *= .955; q += d; }
        gl_FragColor = vec4(vec3(o / 16. * s.z), 1.); }`);
    fin.ultra = passe(u({ ...esp(), t: null, b: null, ao: null, rf: null, ry: null, f: 0, eau: 0, tps: 0, asp: 1.6, auto: new THREE.Vector4(), sol: new THREE.Vector3(), cs: new THREE.Color(), brume: 0, voile: .15 }), ESPACE + `
      uniform sampler2D t, b, ao, rf, ry; uniform float f, eau, tps, asp, brume, voile; uniform vec4 auto_; uniform vec3 sol, cs;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.54); }
      vec2 goutte(vec2 w, float n, float k){ w *= n; float col = floor(w.x); w.y += tps * k * (.3 + hh(vec2(col, n))) + hh(vec2(col, 3.)) * 9.; vec2 id = vec2(col, floor(w.y)), g = fract(w) - .5;
        float a = hh(id + n); if (a > eau * .16) return vec2(0.); g -= (vec2(hh(id + 5.), hh(id + 9.)) - .5) * .5; g.y *= .75; float d = length(g), ray = .07 + .13 * hh(id + 2.); return -g * (1. - smoothstep(ray * .35, ray, d)) * 1.5 / n; }
      float voiture(vec3 p){ vec3 d = p - auto_.xyz; return step(abs(d.x), 1.35) * step(abs(d.z), 2.75) * step(auto_.w, d.y); }
      vec3 eclaire(vec2 q){ vec4 c = textureLod(t, q, 0.); float o = textureLod(ao, q, 0.).r, l = max(c.r, max(c.g, c.b)); vec3 k = min(c.rgb, vec3(40.)) * mix(o, 1., smoothstep(1.2, 3., l));
        float r = 1. - c.a; if (r > .02) { vec4 s = vec4(0.); float e = px.y * (1.5 + 3. * (1. - r)); for (int i = -2; i < 3; i++) s += textureLod(rf, q + vec2(px.x * .6 * float(i), e * float(i)), 0.); s /= 5.; k = mix(k, s.rgb, clamp(s.a * r * 1.15, 0., .92)); } return k; }
      void main(){ vec2 w = v; if (eau > 0.) { vec2 g = vec2(v.x * asp, v.y); w += goutte(g, 7., .35) + goutte(g + 3.7, 15., .12); w = clamp(w, .001, .999); }
        vec3 p = lieu(w); vec2 q = w - vec2(.5, .54); float rr = length(q); vec3 c;
        // flou de mouvement : les objets proches défilent plus vite, ta voiture reste nette
        float k = voiture(p) > .5 ? 0. : f * clamp(16. / -p.z, .12, 1.5) * smoothstep(.03, .5, rr);
        if (k > .002) { c = vec3(0.); float n = 0., g = grain(gl_FragCoord.xy); for (int i = 0; i < 9; i++) { vec2 y = w - q * k * ((float(i) + g) / 9. - .3); float m = i > 0 && voiture(lieu(y)) > .5 ? 0. : 1.; c += eclaire(y) * m; n += m; } c /= max(n, 1.); } else c = eclaire(w);
        { vec3 m0 = min(textureLod(t, w, 0.).rgb, vec3(4.)), moy = (min(textureLod(t, w + vec2(px.x, 0.), 0.).rgb, vec3(4.)) + min(textureLod(t, w - vec2(px.x, 0.), 0.).rgb, vec3(4.)) + min(textureLod(t, w + vec2(0., px.y), 0.).rgb, vec3(4.)) + min(textureLod(t, w - vec2(0., px.y), 0.).rgb, vec3(4.))) * .25;
          c = max(vec3(0.), c + clamp(m0 - moy, -.12, .12) * .75 * (1. - smoothstep(0., .012, k))); }      // netteté
        // lumière du soleil diffusée par la brume
        float loin = 1. - exp(-pow(-p.z * brume, 1.4)); c += cs * pow(max(dot(normalize(p), sol), 0.), 9.) * loin * voile;
        c += cs * textureLod(ry, w, 0.).r * voile * .7; c += textureLod(b, w, 0.).rgb * (.2 + voile * 1.4);
        c = max(vec3(0.), mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.1)); { float lu = dot(c, vec3(.2126, .7152, .0722)); c *= pow(max(lu, .07) / .32, .13); }
        c *= mix(vec3(.95, 1., 1.06), vec3(1.035, 1., .955), smoothstep(0., .7, dot(c, vec3(.33))));
        float r0 = length(v - .5); c *= 1. - smoothstep(.4, 1., r0) * .38; gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hh(gl_FragCoord.xy + fract(tps) * 61.) - .5) * .018; }`.replace(/auto_/g, 'auto1'));
    fin.ultra.uniforms.auto1 = fin.ultra.uniforms.auto;
    fin.miroir = passe(u({ t: null }), `uniform sampler2D t; void main(){ gl_FragColor = vec4(min(texture2D(t, vec2(1. - v.x, v.y)).rgb, vec3(20.)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`);
    fin.quad.frustumCulled = false; fin.scene.add(fin.quad);
  }
  function passer(mat, cible) { fin.quad.material = mat; r.setRenderTarget(cible); r.render(fin.scene, fin.cam); }

  function rendreUltra(flou) {
    const im = fin.image, W = im.width, HH = im.height, tf = Math.tan(cam.fov * Math.PI / 360), inv = cam.matrixWorldInverse;
    const regler = (m, w, h) => { const q = m.uniforms; q.z.value = im.depthTexture; q.tf.value.set(tf * cam.aspect, tf); q.px.value.set(1 / w, 1 / h); return q; };
    r.setRenderTarget(im); r.render(scene, cam);
    regler(fin.passeAo, fin.ao.width, fin.ao.height); passer(fin.passeAo, fin.ao);
    regler(fin.passeAoFlou, fin.ao.width, fin.ao.height).t.value = fin.ao.texture; passer(fin.passeAoFlou, fin.ao2);
    if (reflU.value > 0) { const q = regler(fin.passeRefl, W, HH); q.t.value = im.texture; q.tps.value = horloge; q.ride.value = amb.pluie || 0; passer(fin.passeRefl, fin.refl); }
    const sol = soleilDir.clone().transformDirection(inv), devant = sol.z < -.05 && !amb.nuage && !amb.nuit, e = regler(fin.passeRayons, fin.rayons.width, fin.rayons.height);
    e.s.value.set(-sol.x / sol.z / (tf * cam.aspect) * .5 + .5, -sol.y / sol.z / tf * .5 + .5, devant ? borne(-sol.z * 1.6 - .3, 0, 1) : 0); passer(fin.passeRayons, fin.rayons);
    fin.clair.uniforms.t.value = im.texture; fin.clair.uniforms.p.value.set(1 / W, 1 / HH); passer(fin.clair, fin.a);
    for (let i = 0; i < 3; i++) {
      const k = [1, 2.2, 4.4][i];
      fin.flou.uniforms.t.value = fin.a.texture; fin.flou.uniforms.d.value.set(k / fin.a.width, 0); passer(fin.flou, fin.b);
      fin.flou.uniforms.t.value = fin.b.texture; fin.flou.uniforms.d.value.set(0, k / fin.a.height); passer(fin.flou, fin.a);
    }
    const q = regler(fin.ultra, W, HH), a = vJoueur.g.position.clone().applyMatrix4(inv);
    q.t.value = im.texture; q.b.value = fin.a.texture; q.ao.value = fin.ao2.texture; q.rf.value = fin.refl.texture; q.ry.value = fin.rayons.texture;
    q.f.value = flou; q.eau.value = amb.pluie || 0; q.tps.value = horloge; q.asp.value = L / H; q.auto.value.set(a.x, a.y, a.z, .1);
    q.sol.value.copy(sol); q.cs.value.copy(soleil.color).multiplyScalar(devant ? soleil.intensity * .55 : 0); q.brume.value = amb.brume * 1.6; q.voile.value = amb.neige ? .05 : amb.sol === 'sable' ? .11 : .15;
    passer(fin.ultra, null);
  }

  /* Ce que les carrosseries reflètent : une vraie vue à 360° du circuit */
  function capturerReflets() {
    envAFaire = false;
    if (qualite !== 2) return;
    const caches = [vJoueur.g, ...vRivaux.map(v => v.g), ...vPolice.map(v => v.g), gouttes, flocons, foudre].filter(o => o && o.visible);
    for (const o of caches) o.visible = false;
    scene.position.y = -1.3; scene.updateMatrixWorld(true);
    const cible = pmrem.fromScene(scene, .01, .3, 2900);
    scene.position.y = 0; scene.updateMatrixWorld(true);
    for (const o of caches) o.visible = true;
    envVoiture?.dispose(); envVoiture = cible;
    appliquerReflets();
  }
  function appliquerReflets() {
    const e = qualite === 2 && envVoiture ? envVoiture.texture : null;
    for (const v of [vJoueur, ...vRivaux, ...vPolice]) v?.g.traverse(o => { const m = o.material; if (m?.isMeshStandardMaterial && m.envMap !== e) { m.envMap = e; m.needsUpdate = true; } });
  }

  const soleilDir = new V3(0, 1, 0);
  function rendre(flou) {
    if (qualite === 2) { rendreUltra(flou); return; }
    if (!qualite) { r.setRenderTarget(null); r.render(scene, cam); return; }
    r.setRenderTarget(fin.image); r.render(scene, cam);
    fin.clair.uniforms.t.value = fin.image.texture; fin.clair.uniforms.p.value.set(1 / fin.image.width, 1 / fin.image.height); passer(fin.clair, fin.a);
    for (let i = 0; i < 2; i++) {
      const k = i ? 2.4 : 1;
      fin.flou.uniforms.t.value = fin.a.texture; fin.flou.uniforms.d.value.set(k / fin.a.width, 0); passer(fin.flou, fin.b);
      fin.flou.uniforms.t.value = fin.b.texture; fin.flou.uniforms.d.value.set(0, k / fin.a.height); passer(fin.flou, fin.a);
    }
    fin.sortie.uniforms.t.value = fin.image.texture; fin.sortie.uniforms.b.value = fin.a.texture; fin.sortie.uniforms.f.value = flou; fin.sortie.uniforms.eau.value = amb.pluie || 0; fin.sortie.uniforms.tps.value = horloge; fin.sortie.uniforms.asp.value = L / H;
    passer(fin.sortie, null);
  }

  /* =================================================================
     G. CHANGEMENT DE CIRCUIT
     ================================================================= */
  function changerCircuit() {
    amb = ambianceMeteo(AMBIANCES[circuit.id] || AMBIANCES.collines);
    const cp = cielPhoto(), vrai = cp && photos.ciel[cp[0]], cle = circuit.id + meteo + (vrai ? 'photo' : '');
    if (vrai && !amb.nuage) amb = { ...amb, soleil: { ...amb.soleil, az: vrai.az, el: vrai.el } };
    const s = amb.soleil, rgb = c => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    if (!envCache.has(cle) && vrai) {
      const o = vrai.petit.image.data, F = THREE.DataUtils, e = vrai.petit.clone(); e.image = { ...vrai.petit.image, data: Uint16Array.from(o, (x, i) => i % 4 === 3 ? x : F.toHalfFloat(F.fromHalfFloat(x) * cp[1] * 1.15)) }; e.needsUpdate = true;
      envCache.set(cle, { ciel: vrai.dome, gain: cp[1] * 1.15, env: pmrem.fromEquirectangular(e).texture, sol: texture(textureSol(amb.sol, amb.terre)), bord: texture(textureBordure(circuit.bord)) });
    }
    if (!envCache.has(cle)) {
      const t = texture(textureCiel(amb), false);
      t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.mapping = THREE.EquirectangularReflectionMapping;
      const sol = texture(textureSol(amb.sol, amb.terre));
      envCache.set(cle, { ciel: t, env: pmrem.fromEquirectangular(t).texture, sol, bord: texture(textureBordure(circuit.bord)) });
    }
    const c = envCache.get(cle);
    envActuel = c.env; scene.environment = c.env; vitrine.scene.environment = c.env;
    cielMat.uniforms.t.value = c.ciel; cielMat.uniforms.g.value = c.gain || 1.25;
    const ps = photos.sol[amb.sol];
    solMat.map = ps ? ps.diff : c.sol; solMat.normalMap = ps ? ps.nor : null; solMat.roughnessMap = ps ? ps.rough : null; solMat.needsUpdate = true;
    const bm = rubans.bordG.mesh.material; bm.map = c.bord; bm.needsUpdate = true;
    const h = vrai ? new THREE.Color(...vrai.horizon).multiplyScalar(cp[1] * .92) : rgb(amb.horizon); scene.fog.color.copy(h).multiplyScalar(1.25); scene.fog.density = amb.brume;
    soleil.color.set(s.couleur); soleil.intensity = s.force;
    ambiant.color.set(amb.ambiant[0]); ambiant.groundColor.set(amb.ambiant[1]); ambiant.intensity = amb.ambiant[2];
    r.toneMappingExposure = amb.exposition;
    const special = circuit.id in routes && circuit.id !== 'normale', pret = photos.route && (!special || photos.sol[amb.sol]);
    if (pret) {
      const n = 'photo-' + (special ? circuit.id : 'normale');
      routes[n] ??= texture(textureRoutePhoto(special, amb.neige ? .55 : .3));
      routeMat.map = routes[n]; routeMat.bumpMap = null; routeMat.normalMap = photos.route.nor; routeMat.normalScale.setScalar(amb.pluie ? .22 : .7);
    } else {
      if (special) routes[circuit.id] ??= texture(textureRoute(amb.terre, amb.neige ? .55 : .3));
      routeMat.map = routeMat.bumpMap = routes[circuit.id] || routes.normale;
    }
    detailU.value = pret ? 0 : 1;
    routeMat.roughness = amb.pluie ? 1 : amb.route;
    routeMat.roughnessMap = amb.pluie ? routes.flaques : null; routeMat.envMapIntensity = amb.pluie ? 1.5 : 1; routeMat.bumpScale = amb.pluie ? .35 : 1.2; routeMat.needsUpdate = true;
    if (ps) {                                 // rapproche la teinte de la photo de celle du circuit
      const m = rgb(ps.moy), t = rgb(amb.terre), f = amb.sol === 'neige' ? 1 : amb.sol === 'beton' ? .8 : .55;
      solU.uMoy.value.copy(m); solMat.color.setRGB(...['r', 'g', 'b'].map(k => melange(1, t[k] / m[k], f)));
    } else { solMat.color.setScalar(1); solU.uMoy.value.copy(rgb(amb.terre)); }
    if (amb.pluie) solMat.color.multiplyScalar(.72); routeMat.color.set(amb.nuit ? '#c4c9d6' : '#ffffff').multiplyScalar(amb.pluie ? .55 : 1);
    lots.tete.m.material.color.set('#ffd9a0').multiplyScalar(amb.nuit || amb.sombre ? 7 : .8); phares.visible = !!(amb.nuit || amb.sombre); etoiles.visible = !!(amb.nuit && !amb.pluie); astre.visible = !amb.nuage && !vrai; gouttes.visible = !!amb.pluie; flocons.material.size = amb.tempete ? .13 : .075;
    flocons.geometry.setDrawRange(0, amb.tempete === 2 ? 2600 : amb.tempete ? 1900 : 1100); flocons.visible = !!amb.neige;
    lots.caillou.m.material.color.set({ herbe: '#85806f', sable: '#a87a54', neige: '#a3abb5' }[amb.sol] || '#999');
    if (amb.touffes) lots.touffe.m.material.color.set(amb.touffes);
    lots.murs.m.material.color.set({ herbe: '#cfc3aa', sable: '#bf9166', neige: '#6b4a33' }[amb.sol] || '#999'); lots.toits.m.material.color.set({ herbe: '#83452f', sable: '#a87850', neige: '#edf2f7' }[amb.sol] || '#999');
    lots.fenetres.m.material.emissiveIntensity = amb.sombre ? 2.2 : amb.neige || amb.pluie ? 1.1 : 0;
    ventU.uV.value = 1 + (amb.tempete || 0) * 1.6;
    astre.position.set(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), -Math.cos(s.az) * Math.cos(s.el)).multiplyScalar(2400);
    astre.scale.setScalar(amb.nuit ? 110 : 330); astre.material.color.set(s.couleur).multiplyScalar(amb.nuit ? 3 : 9);
    construireMonts(h);
    envAFaire = 3; reglerReflets(); demanderRessources();

    /* cap cumulé de la route, segment par segment */
    cumul = [0];
    for (const sg of segments) cumul.push(cumul[cumul.length - 1] + sg.courbe / 200 * VIRAGE);

    nuitU.value = amb.nuit ? 1 : amb.sombre ? .55 : amb.pluie ? .2 : 0; construireRue();

    /* végétation et immeubles lointains, hors de portée des voitures */
    const al = alea(41);
    extras = segments.map((_, i) => {
      const l = [], dense = 0.5 + 0.5 * Math.sin(i / NB_SEG * 6.283 * 13) * Math.sin(i / NB_SEG * 6.283 * 29 + 1);
      if (al() < amb.foret * 1.35 * (0.3 + dense)) {
        let t = al(), k = 0; const d = circuit.decors;
        while (k < d.length - 1 && t >= d[k][3]) t -= d[k++][3];
        const x = (17 + Math.pow(al(), 1.6) * 110) * (al() < .5 ? -1 : 1);
        l.push({ type: d[k][0], x, l: (d[k][1] + al() * (d[k][2] - d[k][1])) * M * 1.15, a: al() * 3 });
      }
      const bord = () => al() < .5 ? -1 : 1;
      if (!amb.urbain) {
        if (al() < (amb.sol === 'sable' ? .004 : .011)) l.push({ type: 'maison', x: bord() * (30 + al() * 60), l: .9 + al() * .5, a: al() * 6.3 });
        if (amb.sol === 'herbe' && al() < .03) l.push({ type: 'foin', x: bord() * (20 + al() * 60), l: 1, a: al() * 3 });
        if (amb.sol === 'sable' && al() < .016) l.push({ type: 'mesa', x: bord() * (120 + al() * 240), l: 50 + al() * 90, h: 28 + al() * 50, a: al() * 6 });
        if (amb.sol === 'herbe' && al() < .02) l.push({ type: 'rocher', x: bord() * (17 + al() * 50), l: .8 + al() * 1.8, a: al() * 6 });
      }
      if (amb.nuit && i % 22 === 0) for (const c of [-1, 1])
        l.push({ type: 'immeuble' + (1 + Math.floor(al() * 3)), x: c * (38 + al() * 70), l: 14 + al() * 12, h: 25 + al() * 55, a: 0 });
      return l;
    });
    vider();
  }
  function vider() { poussieres.vider(); debris.liste.length = gomme.liste.length = 0; debris.n = gomme.n = 0; for (const v of [vJoueur, ...vRivaux, ...vPolice]) if (v) v.dGomme = undefined; }

  function reglerReflets() { reflU.value = qualite === 2 ? (amb.pluie ? 1 : amb.nuit ? .75 : amb.neige ? .35 : .12) : 0; }

  function construireMonts(brume) {
    const N = 720, R = 24, p = [], c = [], pente = [], idx = [], [bas, haut, H0] = amb.monts, cb = new THREE.Color(bas), ch = new THREE.Color(haut), roc = cb.clone().lerp(new THREE.Color('#6a625a'), .6).multiplyScalar(.8), t = new THREE.Color();
    for (let k = 0; k <= R; k++) for (let i = 0; i <= N; i++) {
      const a = i % N / N * 6.28318, ray = 720 + k * 58, q = k / R, x = Math.sin(a) * ray, z = -Math.cos(a) * ray;
      const crete = 1 - Math.abs(fractal(x / 330 + 60, z / 330 + 60, 512, 6) * 2 - 1);
      const y = Math.pow(crete, 1.9) * H0 * Math.sin(Math.min(1, q * 1.3) * Math.PI / 2) * (.35 + 1.25 * bruit(x / 700 + 30, z / 700 + 30, 512)) * 1.5 - 6;
      p.push(x, k ? y : -40, z);
      if (k < R && i < N) { const o = k * (N + 1) + i; idx.push(o, o + 1, o + N + 1, o + 1, o + N + 2, o + N + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1], raide = 1 - (amb.neige ? lisse(.12, .4, n[i + 1]) : lisse(.62, .86, n[i + 1])), tache = bruit(p[i] / 14 + 90, p[i + 2] / 14 + 90, 512);
      t.copy(cb).multiplyScalar(.78 + tache * .45).lerp(ch, lisse(H0 * (amb.neige ? .02 : .3), H0 * (amb.neige ? .4 : .7), y + (tache - .5) * H0 * .3)).lerp(roc, raide * .85);
      t.lerp(brume, borne((amb.nuit ? .35 : .3) + (amb.nuage ? .35 : 0) + Math.hypot(p[i], p[i + 2]) / 9000 - borne(y / H0, 0, 1) * .1, 0, .94));
      c.push(t.r, t.g, t.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); monts.geometry.dispose(); monts.geometry = g;
  }

  /* =================================================================
     H. LA ROUTE, IMAGE PAR IMAGE
     ================================================================= */
  const T = { x: new Float32Array(TRANCHES), y: new Float32Array(TRANCHES), z: new Float32Array(TRANCHES), a: new Float32Array(TRANCHES), s0: 0, i0: 0 };
  const DS = PAS_SEG * SEG_M();
  function SEG_M() { return 200 * M; }

  function cap(d) {                          // cap total de la route à la distance d (unités du jeu)
    const p = d / SEG, i = Math.floor(p), k = mod(i, NB_SEG);
    return Math.floor(i / NB_SEG) * cumul[NB_SEG] + cumul[k] + (p - i) * (cumul[k + 1] - cumul[k]);
  }
  const doux = a => 1.25 * Math.tanh(a / 1.25);          // évite que la route se replie sur elle-même

  function tracer(dCam) {
    let i0 = Math.floor((dCam - 19000) / SEG);           // 58 m derrière, pour le rétroviseur
    i0 -= mod(i0, PAS_SEG);                              // toujours les mêmes points : la route ne tremble pas
    const s0 = (i0 * SEG - dCam) * M, c0 = cap(dCam);
    T.i0 = i0; T.s0 = s0;
    const kc = Math.floor(-s0 / DS), sc = s0 + kc * DS, angle = k => doux(cap((i0 + k * PAS_SEG) * SEG) - c0);
    for (let k = 0; k < TRANCHES; k++) { T.a[k] = angle(k); T.y[k] = segments[mod(i0 + k * PAS_SEG, NB_SEG)].y1 * M; }
    T.x[kc] = T.a[kc] * sc / 2; T.z[kc] = -sc;
    for (let k = kc; k < TRANCHES - 1; k++) { const m = (T.a[k] + T.a[k + 1]) / 2; T.x[k + 1] = T.x[k] + Math.sin(m) * DS; T.z[k + 1] = T.z[k] - Math.cos(m) * DS; }
    for (let k = kc; k > 0; k--) { const m = (T.a[k] + T.a[k - 1]) / 2; T.x[k - 1] = T.x[k] - Math.sin(m) * DS; T.z[k - 1] = T.z[k] + Math.cos(m) * DS; }
  }

  function relief(i, x) {
    if (!amb.relief) return 0;
    const a = i / NB_SEG * 6.28318, d = Math.abs(x);
    const n1 = Math.sin(a * 37 + x * .11) + Math.sin(a * 61 - x * .07 + 1.3), n2 = Math.sin(a * 9 + x * .017) + .5 * Math.sin(a * 17 + x * .03 + 2);
    return amb.relief * (lisse(9, 40, d) * .5 * (n1 + .8) + lisse(60, 300, d) * 7 * (n2 + 1.1));
  }

  /* (s, x) en mètres -> position 3D ; .a = cap de la route à cet endroit */
  const sortie = new V3();
  function placer(s, x, o = sortie) {
    const p = borne((s - T.s0) / DS, 0, TRANCHES - 1.001), k = Math.floor(p), t = p - k;
    const a = T.a[k] + (T.a[k + 1] - T.a[k]) * t, n = borne(x, -8, 8);
    o.x = T.x[k] + (T.x[k + 1] - T.x[k]) * t + Math.cos(a) * n + (x - n);
    o.z = T.z[k] + (T.z[k + 1] - T.z[k]) * t + Math.sin(a) * n;
    o.y = T.y[k] + (T.y[k + 1] - T.y[k]) * t + relief(T.i0 + p * PAS_SEG, x);
    o.a = a; o.pente = Math.atan((T.y[k + 1] - T.y[k]) / DS);
    return o;
  }

  function majRubans() {
    const dep = Math.floor(T.i0 * SEG * M / 24.54) * 24.54;
    for (const [nom, q] of Object.entries(rubans)) {
      const { cols, n, pos, uv, col } = q, sol = nom.startsWith('sol'), bord = nom.startsWith('bord');
      for (let k = 0; k < TRANCHES; k++) {
        const i = T.i0 + k * PAS_SEG, ca = Math.cos(T.a[k]), sa = Math.sin(T.a[k]), v = i * SEG * M - dep;
        const vibreur = bord && Math.abs(segments[mod(i, NB_SEG)].courbe) > 1.4;
        for (let j = 0; j < n; j++) {
          const o = (k * n + j), x = cols[j], c = borne(x, -8, 8), dx = Math.abs(x);
          pos[o * 3] = T.x[k] + ca * c + x - c; pos[o * 3 + 2] = T.z[k] + sa * c;
          let y = T.y[k];
          if (sol) {
            y += relief(i, x) + (dx < 7 ? -.05 : 0);
            const a = i / NB_SEG * 6.28318, m = 1 + .1 * Math.sin(a * 23 + x * .06) + .08 * Math.sin(a * 71 - x * .19), t = 1 - lisse(6.7, 10, dx);
            col[o * 3] = m * (1 + .1 * t); col[o * 3 + 1] = m * (1 - .06 * t); col[o * 3 + 2] = m * (1 - .08 * t);
            uv[o * 2] = x / 6; uv[o * 2 + 1] = v / 6.135;
          } else if (bord) {
            y += dx > BORD + .1 ? .015 : .004;
            uv[o * 2] = (vibreur ? .05 : .55) + (dx > BORD + .1 ? .38 : 0); uv[o * 2 + 1] = v / 2.454;
          } else { uv[o * 2] = x / BORD / 2 + .5; uv[o * 2 + 1] = v / 12.27; }
          pos[o * 3 + 1] = y;
        }
      }
      q.fin();
    }
  }

  function majDecor() {
    const premier = T.i0 + 4, dernier = T.i0 + TRANCHES * PAS_SEG - 4, q = new V3();
    for (let i = premier; i < dernier; i++) {
      const k = mod(i, NB_SEG), s = T.s0 + (i - T.i0) * SEG * M;
      if (s < -50) continue;
      const vraieRue = rue.length && qualite > 0;
      if (vraieRue) {
        for (const o of rue[k]) if (lots[o.lot]) {
          const e = placer(s, o.x, q); lots[o.lot].mettre(e, -e.a + o.a, o.e, o.e, o.e);
          if (amb.nuit && o.bord && k % 3) { const cote = Math.sign(o.x), f = placer(s, cote * (o.bord - .3), q); f.y += 6 + k % 4; lots['neon' + k % 3].mettre(f, -f.a, .2, 2.4 + k % 3, .8); f.y += .4; lots['neon' + (k + 1) % 3].mettre(f, -f.a, .12, .18, 5); }
        }
        if (i % 22 === 11) for (const c of [-1, 1]) { const f = placer(s, c * 14.9, q); f.y += .02; lots['m_' + (i % 44 === 11 ? 'banc' : 'borne')].mettre(f, -f.a + (c > 0 ? Math.PI : 0), 1, 1, 1); }
        if (i % 14 === 5) for (const c of [-1, 1]) { const f = placer(s, c * 16.3, q); lots['m_palmette' + (k + (c > 0 ? 1 : 0)) % 2].mettre(f, k * 1.3, .8, .8, .8); }
      }
      for (const o of segments[k].decors) {
        if (o.type === 'portique') continue;
        if (vraieRue && o.type.startsWith('immeuble')) continue;
        if (o.type === 'palmier') { const e = placer(s, o.x * BORD, q); if (vraieRue) { lots['m_palmier' + k % 3].mettre(e, k * 2.1, .92, .92, .92); e.y += .01; lots.m_bac.mettre(e, -e.a, 1, 1, 1); } else poserObjet('arbre', e, 3.6, k); continue; }
        if (vraieRue && o.type.startsWith('lampe')) { const e = placer(s, o.x * BORD, q), an = -e.a + (o.x > 0 ? Math.PI : 0), t = lots.m_candelabre; t.mettre(e, an, 1, .9, 1); if (amb.nuit || amb.sombre) { const f = placer(s, o.x * BORD * .66, q); f.y += .03; lots.flaque.mettre(f, -f.a, 9, 1, 13); } continue; }
        const x = o.x * BORD, l = o.l * M, p = placer(s, x, q);
        if (o.type === 'lampeG' || o.type === 'lampeD') {
          const an = -p.a + (o.x > 0 ? Math.PI : 0);
          lots.poteau.mettre(p, an, 1, 1, 1); lots.tete.mettre(p, an, 1, 1, 1); if (!amb.nuit && !amb.sombre) continue;
          const f = placer(s, x * .74, q); f.y += .03; lots.flaque.mettre(f, -f.a, 9, 1, 13);
        } else {
          if (amb.nuit && o.type.startsWith('immeuble') && k % 3) {      // enseignes lumineuses
            const cote = Math.sign(o.x), e = placer(s - l * .3, x - cote * (l / 2 + .25), new V3()), hh = 3 + k * 13 % 7;
            e.y += hh; lots['neon' + k % 3].mettre(e, -e.a, .18, 1.6 + k * 5 % 3, .7); e.y += .4; lots['neon' + (k + 1) % 3].mettre(e, -e.a, .1, .16, 2.6);
          }
          poserObjet(o.type, p, l, k * 1.7, l * (1.6 + (k * 7 % 10) / 5));
        }
      }
      if (qualite || i % 2) for (const o of extras[k]) if (!(vraieRue && o.type.startsWith('immeuble'))) poserObjet(o.type, placer(s, o.x, q), o.l, o.a, o.h);
      if (amb.foret && amb.sol !== 'sable' && i % 5 === 0 && s < 260) for (const c of [-1, 1]) { const f = placer(s, c * 15.6, q); lots.cloture.mettre(f, -f.a, 1, 1, 1); }
      if (amb.touffes && qualite && s > -3 && s < 75) for (let t = 0; t < (amb.sol === 'herbe' ? (qualite === 2 ? 24 : 7) : qualite === 2 ? 4 : 2); t++) {
        const h = Math.sin(k * 12.9898 + t * 78.233) * 43758.5453, f = h - Math.floor(h), g = f * 97 % 1;
        const x = (7.2 + g * g * 15) * (t % 2 ? 1 : -1), e = .5 + f * .55;
        lots[amb.sol === 'herbe' && f > .86 ? 'fleur' : 'touffe'].mettre(placer(s + f * .6, x, q), f * 6, e, e * .55, e);
      }
    }
    if (!amb.urbain && qualite) for (let i = premier; i < dernier; i++) {      // cailloux au bord de la route
      const k = mod(i, NB_SEG), s = T.s0 + (i - T.i0) * SEG * M; if (s < -3) continue; if (s > 70) break;
      for (let t = 0; t < (qualite === 2 ? 7 : 3); t++) {
        const h = Math.sin(k * 45.164 + t * 94.673) * 24634.6345, f = h - Math.floor(h), g = f * 89 % 1, e = .04 + Math.pow(f * 53 % 1, 5) * .24;
        const p = placer(s + f * .6, (7.05 + g * g * 5) * (t % 2 ? 1 : -1), q); p.y += .01; lots.caillou.mettre(p, f * 40, e * 1.2, e, e);
      }
    }
    const toutes = [joueur, ...rivaux, ...policiers];
    if (amb.pluie || amb.nuit) for (const o of toutes) {     // feux rouges reflétés par la route
      const s = (o.d - joueur.d) * M + RECUL_CAMERA - 4;
      if (s > -1 && s < 160 && !o.accident) { const f = placer(s, o.x * BORD, q); f.y += .02; lots.reflet.mettre(f, -f.a, 2.3, 1, 5); }
    }
    if (amb.nuit || amb.sombre) for (const o of toutes) {     // lueur des phares sur la route
      const s = (o.d - joueur.d) * M + RECUL_CAMERA + 8.5;
      if (s > -40 && s < 300) { const f = placer(s, o.x * BORD, q); f.y += .025; lots.phare.mettre(f, -f.a, 4.6, 1, 14); }
    }
    majCombat(joueur.d - RECUL_CAMERA / M);
    for (const l of Object.values(lots)) l.fin();
    // la ligne d'arrivée, si elle est dans le champ
    const sLigne = mod(300 - (T.i0 * SEG), LONGUEUR) * M + T.s0, vu = sLigne < 530;
    depart.visible = ligne.visible = vu;
    if (vu) for (const o of [depart, ligne]) { const p = placer(sLigne, 0, q); o.position.copy(p); o.position.y += o === ligne ? .012 : 0; o.rotation.set(0, -p.a, 0); }
  }

  /* L'arbre lointain est une photo de l'arbre en volume : même silhouette, même couleur */
  function photographier(nom, fond) {
    const lot = lots[nom + 'V'], c = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    const sc = new THREE.Scene(), vue = new THREE.OrthographicCamera(-.5, .5, 1, 0, -2, 2);
    const vide = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShaderMaterial({ blending: THREE.NoBlending, depthTest: false, depthWrite: false, uniforms: { c: { value: new THREE.Color(fond) } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c, 0.); }' }));
    vide.renderOrder = -1; vide.frustumCulled = false;
    const mat = new THREE.MeshBasicMaterial({ map: lot.m.material.map, vertexColors: true, alphaTest: .4 });
    const geo = lot.m.geometry.clone(), co = geo.attributes.color, no = geo.attributes.normal;     // dessous à l'ombre, dessus éclairé
    for (let i = 0; i < co.count; i++) { const k = borne(.62 + no.getY(i) * .42 + no.getX(i) * .16, .4, 1.15) * co.getX(i); co.setXYZ(i, k, k, k); }
    sc.add(vide, new THREE.Mesh(geo, mat));
    r.setRenderTarget(c); r.clear(); r.render(sc, vue); r.setRenderTarget(null);
    lots[nom].m.material.map = c.texture; lots[nom].m.material.alphaTest = .3; lots[nom].m.material.needsUpdate = true;
    mat.dispose(); vide.material.dispose(); vide.geometry.dispose(); geo.dispose();
  }

  /* De près : arbre en volume (Ultra) ; de loin : version simple */
  const choisirLot = (nom, p) => qualite === 2 && p.z > -85 && lots[nom + 'V'].n < 420 ? lots[nom + 'V'] : lots[nom];
  function poserObjet(type, p, l, a, h) {
    if (type === 'arbre') { const k = Math.floor(l * 977) % 3; if (k) { p.y -= .06; choisirLot('arbre' + k, p).mettre(p, a, l * 1.25, l * (k === 1 ? 1.75 : 1.5), l * 1.25); return; } }
    const lot = type === 'maison' ? lots.murs : lots[type]; if (!lot) return;
    p.y -= .06;
    if (type === 'maison') { p.y -= .25; for (const k of ['murs', 'toits', 'fenetres']) lots[k].mettre(p, a, l, l, l); return; }
    if (type === 'foin') { lot.mettre(p, a, 1, 1, 1); return; }
    if (type === 'mesa') { p.y -= 3; lot.mettre(p, a, l, h, l); return; }
    if (type.startsWith('sapin')) choisirLot(type, p).mettre(p, a, l, l * 1.75, l);
    else if (type === 'arbre') choisirLot(type, p).mettre(p, a, l * 1.25, l * 1.35, l * 1.25);
    else if (type === 'buisson') lot.mettre(p, a, l, l * .55, l);
    else if (type.startsWith('rocher')) choisirLot(type, p).mettre(p, a, l, l * .8, l);
    else if (type === 'cactus') choisirLot(type, p).mettre(p, a, l * .85, l * .95, l * .85);
    else if (type.startsWith('fleche')) lot.mettre(p, -p.a, l, l * .95, l);
    else if (type.startsWith('immeuble')) lot.mettre(p, -p.a, l, h, l);
  }

  /* =================================================================
     I. VOITURES, IMAGE PAR IMAGE
     ================================================================= */
  function placerVoiture(v, o, dCam, dt, freine) {
    const s = (o.d - dCam) * M, p = placer(s, o.x * BORD), vit = o.v * M;
    v.g.visible = s > -55 && s < 520;
    if (!v.g.visible) return;
    const pres = s > 0 && s < 32; for (const d of v.detail) d.visible = pres;      // l'habitacle ne se voit que de près
    const suivi = 1 - Math.exp(-dt * 8);
    v.lacet += (o.penche * .1 * Math.min(1, vit / 12) - v.lacet) * suivi;
    const acc = dt > 0 ? borne((vit - v.vAvant) / dt, -30, 15) : 0; v.vAvant = vit;
    v.tangage += (acc * .0022 - v.tangage) * suivi * .6; v.roulis += (o.penche * .035 - v.roulis) * suivi;
    const saut = o.horsRoute && vit > 3 ? (Math.random() - .5) * .05 : (Math.random() - .5) * .004 * Math.min(1, vit / 20);
    const ca = Math.cos(o.tonneau);
    v.g.position.set(p.x, p.y + saut * .6 + o.saut + (1 - ca) * .72, p.z); v.g.rotation.set(p.pente * ca, -p.a - v.lacet + o.vrille, o.tonneau);
    v.om.visible = !o.tonneau;
    v.arme.visible = combat; v.bulle.visible = combat && !!o.arm && o.arm.bouclier > 0 && (o.arm.bouclier > 1 || horloge * 8 % 1 > .4);
    if (combat && o.arm && o.arm.creve > 0) v.roulis += (Math.random() - .5) * .03;
    const U = v.U, g = o.deg;
    U.uDeg.value.set(g.av, g.ar, g.g, g.d); U.uToit.value = g.toit;
    U.uNeige.value = amb.neige ? Math.min(.92, .42 + temps * .009) * (1 - Math.min(.35, usure(o) * .4)) : 0;
    U.uSale.value = Math.min(1, o.sale + Math.min(.45, temps * (amb.sol === 'sable' ? .006 : amb.neige ? .0015 : .0025)));
    U.uTerre.value.setRGB(amb.poussiere[0] * .5, amb.poussiere[1] * .5, amb.poussiere[2] * .5);
    v.pl.rotation.z = g.ar > .35 ? (g.ar - .3) * .55 : 0; v.pl.position.z = v.zPlaque - g.ar * .12; v.pl.visible = g.ar < .85;
    v.caisse.rotation.set(v.tangage, 0, v.roulis + saut * .3); v.caisse.position.y = saut * .3;
    v.tour = (v.tour - vit * dt / v.rayon) % 6.283;
    for (const w of v.roues) { w.roue.rotation.x = v.tour; if (w.avant) w.pivot.rotation.y = -v.lacet * 3.2; w.pivot.rotation.z = w.s * (w.s > 0 ? g.d : g.g) * .16 + (w.avant ? w.s * g.av * .08 : 0); }
    effetsVoiture(v, o, dt, s, vit);
    v.feux.emissiveIntensity = freine ? 7 : amb.nuit || amb.sombre || amb.pluie ? 2.2 : .7;
  }

  function voiturePour(i, couleur, plaque, lieu = 'course') {
    const cle = [i, couleur, plaque, lieu].join('|');
    if (!voituresCache.has(cle)) voituresCache.set(cle, creerVoiture(i, couleur, plaque));
    return voituresCache.get(cle);
  }

  /* Voiture du joueur : une dans la course, une dans la vitrine */
  let choixActuel = null;
  /* Refait les plaques après un changement de noms */
  function renommer() {
    for (const v of vRivaux) scene.remove(v.g);
    vRivaux.length = 0; voituresCache.clear();
    if (choixActuel) choisir(...choixActuel);
  }
  function choisir(i, couleur) {
    choixActuel = [i, couleur];
    if (vJoueur) scene.remove(vJoueur.g);
    vJoueur = voiturePour(i, couleur, nomJoueur); scene.add(vJoueur.g); appliquerReflets();
    if (vitrine.v) vitrine.scene.remove(vitrine.v.g);
    vitrine.v = voiturePour(i, couleur, VOITURES[i].nom, 'vitrine'); vitrine.v.feux.emissiveIntensity = 2.5;
    vitrine.scene.add(vitrine.v.g);
  }

  function dessinerVitrine() {
    const w = Math.min(640, toile.width), h = Math.min(Math.round(w / 1.6), toile.height), c = $('g-apercu').getContext('2d');
    vitrine.v.g.rotation.y = horloge * .6 + .5;
    r.setRenderTarget(null); r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.setScissorTest(true); r.clear();
    const e = r.toneMappingExposure; r.toneMappingExposure = 1; r.render(vitrine.scene, vitrine.cam); r.toneMappingExposure = e;
    r.setScissorTest(false); r.setViewport(0, 0, toile.width, toile.height);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.drawImage(toile, 0, toile.height - h, w, h, 0, 0, c.canvas.width, c.canvas.height);
  }

  /* =================================================================
     J. UNE IMAGE
     ================================================================= */
  const pret = () => { demarre = true; signaler(); };
  function garnirRivaux() {
    while (vRivaux.length < rivaux.length) { const a = rivaux[vRivaux.length], v = creerVoiture(a.modele, a.couleur, a.nom, vRivaux.length + 2, a.habit); vRivaux.push(v); scene.add(v.g); envAFaire = 2; }
  }

  /* Prépare tous les effets en parallèle, sans bloquer le menu */
  async function preparer() {
    while (enChargement) await new Promise(ok => setTimeout(ok, 40));
    garnirRivaux(); while (vPolice.length < 2) vPolice.push(creerPolice());
    if (!r.compileAsync) return;
    const passes = qualite === 2 ? ['passeAo', 'passeAoFlou', 'passeRefl', 'passeRayons', 'ultra', 'clair', 'flou', 'miroir'] : qualite ? ['clair', 'flou', 'sortie', 'miroir'] : ['miroir'], attente = [];
    r.setRenderTarget(qualite ? fin.image : null); attente.push(r.compileAsync(scene, cam));
    for (const n of passes) {
      const q = new THREE.Mesh(fin.quad.geometry, fin[n]), sc = new THREE.Scene(); sc.add(q);
      r.setRenderTarget(['ultra', 'sortie', 'miroir'].includes(n) ? null : fin.a); attente.push(r.compileAsync(sc, fin.cam));
    }
    r.setRenderTarget(null); attente.push(r.compileAsync(vitrine.scene, vitrine.cam));
    await Promise.race([Promise.all(attente), new Promise(ok => setTimeout(ok, 25000))]);
  }

  function image(dt) {
    const j = joueur, ratio = j.v / VITESSE_MAX, fige = etat === 'pause';
    if (fige) dt = 0;
    horloge += etat === 'pause' ? 0 : dt;
    if (etat === 'menu') dessinerVitrine();

    const dCam = j.d - RECUL_CAMERA / M;
    tracer(dCam); majRubans(); majDebris(dt, dCam); majDecor();

    placerVoiture(vJoueur, j, dCam, dt, j.frein && etat !== 'decompte');
    vJoueur.flammes.visible = !!j.enNitro && etat === 'course';
    if (vJoueur.flammes.visible) vJoueur.flammes.scale.set(1, 1, .7 + Math.random() * .7);
    garnirRivaux();
    rivaux.forEach((o, i) => placerVoiture(vRivaux[i], o, dCam, dt, o.frein));
    majPolice3d(dCam, dt); majMeteo(dt);

    // poussière dans l'herbe, fumée au freinage
    if (dt > 0 && etat === 'course') {
      const pneus = c => { for (const s of [-1, 1]) if (Math.random() < .6 * dt * 60) poussieres.emettre(j.d - 430, j.x * BORD + s * .75, c, .55 + Math.random() * .5, .5 + Math.random() * .5); };
      if (j.horsRoute && ratio > .08) pneus(amb.poussiere); else if (j.frein && ratio > .45) pneus([.62, .62, .64]);
    }
    poussieres.maj(dt, dCam);

    /* caméra */
    const lat = j.x * BORD, p = placer(0, 0), sol = Math.max(p.y, placer(RECUL_CAMERA, 0).y);
    const tremble = secousse * .16 + (j.enNitro ? .012 : 0) + (j.horsRoute ? .03 * ratio : 0), al = () => (Math.random() - .5) * 2 * (fige ? 0 : tremble);
    cam.position.set(lat * .94 + al(), sol + HAUTEUR_CAMERA + relief(T.i0 - T.s0 / (SEG * M), lat * .94) + al(), 0);
    const vise = placer(17, lat * .8); capGlisse += (borne(vise.x - lat * .8, -4, 4) - capGlisse) * (dt ? 1 - Math.exp(-dt * 5) : 0);
    cam.lookAt(lat * .86 + capGlisse * .55, vise.y + 1.0, -17);
    const champ = (L / H < .8 ? 74 : CHAMP) + Math.min(1.3, ratio) * 9 + (j.enNitro ? 5 : 0);
    cam.fov += (champ - cam.fov) * (1 - Math.exp(-Math.max(dt, .001) * 4)); cam.updateProjectionMatrix();

    /* ciel et soleil : ils tournent quand la route tourne */
    const total = cap(dCam); cielGroupe.position.copy(cam.position).y -= 2; cielGroupe.rotation.y = total;
    const s = amb.soleil, dir = new V3(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), -Math.cos(s.az) * Math.cos(s.el)).applyAxisAngle(new V3(0, 1, 0), total);
    soleilDir.copy(dir); cam.updateMatrixWorld();
    const portee = qualite === 2 ? 64 : 38, sc = soleil.shadow.camera;         // en Ultra, les ombres portent plus loin
    if (sc.right !== portee) { sc.left = sc.bottom = -portee; sc.right = sc.top = portee; sc.far = portee * 5; sc.updateProjectionMatrix(); }
    soleil.target.position.set(cam.position.x, sol, 14 - portee); soleil.position.copy(soleil.target.position).addScaledVector(dir, portee * 2.5);
    if (amb.nuit || amb.sombre) {
      const f = vJoueur.g.position, a = vJoueur.g.rotation.y;
      phares.position.set(f.x - Math.sin(a) * 2.2, f.y + .75, f.z - Math.cos(a) * 2.2);
      phares.target.position.set(f.x - Math.sin(a) * 24, f.y - .2, f.z - Math.cos(a) * 24);
    }
    if (amb.neige) {
      const q = flocons.geometry.attributes.position, d = j.d * M, B = [36, 14, 44];
      for (let i = 0; i < neige.length; i += 3) {
        const v = 1 + neige[i] * .8;
        q.array[i] = (mod(neige[i] + Math.sin(horloge * .7 + i) * .012 + horloge * .16 * (amb.tempete || 0), 1) - .5) * B[0] + cam.position.x;
        q.array[i + 1] = mod(neige[i + 1] - horloge * v / B[1], 1) * B[1] - 5 + cam.position.y;
        q.array[i + 2] = -mod(neige[i + 2] - d / B[2], 1) * B[2] - 1.6;
      }
      q.needsUpdate = true;
    }
    poussieres.eclairer();
    if (envAFaire && --envAFaire <= 0) capturerReflets();
    rendre(etat === 'course' ? borne(ratio - .55, 0, 1) * .085 + (j.enNitro ? .05 : 0) : 0);
    dessinerMiroir();
    adapter(dt);
  }

  /* Si le PC est trop lent, baisse la résolution petit à petit. Si la baisse
     n'apporte rien (écran limité à 30 images/s, par exemple), on l'annule. */
  let moyenne = 1 / 60, attente = 0, avantBaisse = 0, bloque = false;
  function adapter(dt) {
    if (etat !== 'course' || dt <= 0) { attente = 0; return; }
    moyenne += (dt - moyenne) * .05; attente += dt;
    if (attente < 1) moyenne = 1 / 60;          // ignore le temps de chargement
    if (bloque || attente < 2.5) return;
    if (avantBaisse && moyenne > avantBaisse * .92) { echelle = Math.min(1, echelle + .15); bloque = true; taille(); return; }
    avantBaisse = 0;
    if (moyenne > 1 / 42 && echelle > .56) { avantBaisse = moyenne; echelle -= .15; attente = 0; taille(); }
  }

  function taille() {
    let dpr = Math.min(window.devicePixelRatio || 1, qualite ? 1.5 : 1) * echelle;
    if (qualite === 2) dpr *= borne(2880 / (innerWidth * dpr), 1, 1.5);      // calcule plus de points que l'écran : bords plus doux
    L = innerWidth; H = innerHeight;
    r.setSize(Math.max(2, Math.round(L * dpr)), Math.max(2, Math.round(H * dpr)), false);
    cam.aspect = L / H; cam.updateProjectionMatrix();
    const w = toile.width, h = toile.height;
    const mw = Math.min(L * (L < H ? .27 : .32), 340), mh = mw / 4, mx = (L - mw) / 2, my = H < 480 ? 92 : 118, e = w / L, st = $('miroir').style;
    st.left = mx - 3 + 'px'; st.top = my - 3 + 'px'; st.width = mw + 6 + 'px'; st.height = mh + 6 + 'px';
    miroir.rect = [Math.round(mx * e), Math.round((H - my - mh) * e), Math.round(mw * e), Math.round(mh * e)];
    if (qualite) { fin.image.setSize(w, h); fin.a.setSize(w >> 2 || 1, h >> 2 || 1); fin.b.setSize(w >> 2 || 1, h >> 2 || 1); }
    if (qualite === 2) { fin.ao.setSize(w >> 1, h >> 1); fin.ao2.setSize(w >> 1, h >> 1); fin.refl.setSize(w >> 1, h >> 1); fin.rayons.setSize(w >> 2, h >> 2); }
  }

  function reglerQualite(q) {
    if ((q > 0) !== (qualite > 0) && photos.voitures.fleche) { qualite = q; voituresCache.clear(); for (const v of [...vRivaux, ...vPolice]) scene.remove(v.g); vRivaux.length = vPolice.length = 0; choisir(...choixActuel); }
    qualite = q; finU.value = q ? 1 : 0; echelle = 1; avantBaisse = 0; bloque = false;
    const n = [1024, 2048, 4096][q];
    if (amb && circuit) { reglerReflets(); envAFaire = 3; if (q !== 2) appliquerReflets(); }
    soleil.shadow.mapSize.set(n, n); soleil.shadow.map?.dispose(); soleil.shadow.map = null;
    r.shadowMap.type = q ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    scene.traverse(o => { if (o.material?.isMaterial) o.material.needsUpdate = true; });
    taille();
  }

  return { initialiser, preparer, pret, renommer, impact, explosion, foudroyer: () => { prochainEclair = 0; }, vider, taille, changerCircuit, choisir, image, reglerQualite, infos: () => ({ moyenne, echelle, appels: r.info.render.calls, triangles: r.info.render.triangles }) };
})();
