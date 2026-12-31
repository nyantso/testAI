'use strict';

/* =====================================================================
   SONS ENREGISTRÉS (moteur V8, pneus, chocs, pluie, tonnerre, police)
   Les auteurs sont cités dans l'écran « Crédits » du menu.
   Si le fichier ressources/sons.js manque, game.js garde ses sons fabriqués.

   RÉGLAGES : change ces volumes à ton goût (0 = coupé, 1 = normal, 2 = double)
   ===================================================================== */
const VOLUMES = {
  moteur: 1, adversaires: 1, pneus: 1, chocs: 1, vent: 1, nitro: 1, pluie: 1, tonnerre: 1, sirene: 1, armes: 1,
};

/* Voix de chaque voiture. hauteur : plus haut = plus aigu ; grave : basses ;
   brillance : fréquence maximale laissée passer (Hz) ; grain : saturation */
const VOIX = [
  { hauteur: 1.00, grave: 0.55, brillance: 5200, grain: 1.6 },   // Comète : V8 sportif
  { hauteur: 1.30, grave: 0.30, brillance: 7500, grain: 2.2 },   // Flèche : aigu et nerveux
  { hauteur: 1.16, grave: 0.35, brillance: 3600, grain: 1.2 },   // Puma : petite cylindrée
  { hauteur: 0.80, grave: 0.85, brillance: 3400, grain: 1.5 },   // Titan : grave et sourd
];

const REGIME_SON = 5570;                      // tours/minute des enregistrements
const RALENTI = 1050, REGIME_MAX = 7000;
const RAPPORTS = [0.17, 0.32, 0.48, 0.66, 0.85, 1.3];     // vitesse maximale de chaque rapport (1 = 240 km/h)

/* Régime selon la vitesse ; "boite" retient le rapport engagé */
function regimeMoteur(v, boite) {
  while (boite.r < RAPPORTS.length - 1 && v > RAPPORTS[boite.r] * 0.97) { boite.r++; boite.change = true; }
  while (boite.r > 0 && v < RAPPORTS[boite.r - 1] * 0.8) boite.r--;
  return Math.max(RALENTI, v / RAPPORTS[boite.r] * REGIME_MAX);
}

class SonVrai {
  constructor(ctx, sortie, sons) {
    this.c = ctx; this.s = sons;
    const lim = this.limiteur = ctx.createDynamicsCompressor();
    lim.threshold.value = -7; lim.knee.value = 6; lim.ratio.value = 10; lim.attack.value = 0.004; lim.release.value = 0.18;
    this.sortie = ctx.createGain(); this.sortie.gain.value = 1.5;
    this.sortie.connect(lim).connect(sortie);
    // la fin de la boucle « lâcher de gaz » rejoint exactement son début
    const d = sons.v8dec.getChannelData(0), n = d.length, ecart = d[0] - d[n - 1];
    for (let i = 0; i < 220; i++) d[n - 220 + i] += ecart * i / 220;
    const b = this.bruit = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;

    this.joueur = this.creerMoteur();
    this.autres = [0, 1, 2].map(() => this.creerMoteur());
    this.pneus = this.boucle(sons.pneus);
    this.pluie1 = this.boucle(sons.pluie1); this.pluie2 = this.boucle(sons.pluie2);
    this.sirene = this.boucle(sons.sirene, true); this.yelp = this.boucle(sons.yelp, true);
    this.vent = this.boucle(b, false, ['lowpass', 500, 0.5]);
    this.terre = this.boucle(b, false, ['lowpass', 170, 0.8]);
    this.eau = this.boucle(b, false, ['bandpass', 2600, 0.5]);
    this.souffle = this.boucle(b, false, ['bandpass', 1500, 0.7]);
  }

  boucle(tampon, stereo, filtre) {
    const c = this.c, o = { src: c.createBufferSource(), g: c.createGain() };
    o.src.buffer = tampon; o.src.loop = true; o.g.gain.value = 0;
    let n = o.src;
    if (filtre) { o.f = c.createBiquadFilter(); [o.f.type, o.f.frequency.value, o.f.Q.value] = filtre; n = n.connect(o.f); }
    n = n.connect(o.g);
    if (stereo) { o.pan = c.createStereoPanner(); n = n.connect(o.pan); }
    n.connect(this.sortie); o.src.start(0, Math.random() * tampon.duration);
    return o;
  }

  creerMoteur() {
    const c = this.c, m = { boite: { r: 0 }, rpm: RALENTI, charge: 0 }, src = t => { const s = c.createBufferSource(); s.buffer = t; s.loop = true; s.start(0, Math.random() * t.duration); return s; };
    m.src = [src(this.s.v8acc), src(this.s.v8dec), src(this.s.grave)];
    m.gs = m.src.map(s => { const g = c.createGain(); g.gain.value = 0; s.connect(g); return g; });
    m.sat = c.createWaveShaper(); m.bas = c.createBiquadFilter(); m.bas.type = 'lowpass';
    const e1 = c.createBiquadFilter(), e2 = c.createBiquadFilter();         // résonances fixes de l'échappement
    e1.type = e2.type = 'peaking'; e1.frequency.value = 125; e1.gain.value = 5; e1.Q.value = 1; e2.frequency.value = 480; e2.gain.value = 4; e2.Q.value = 1.2;
    m.g = c.createGain(); m.g.gain.value = 0; m.pan = c.createStereoPanner();
    for (const g of m.gs) g.connect(m.sat);
    m.sat.connect(e1).connect(e2).connect(m.bas).connect(m.g).connect(m.pan).connect(this.sortie);
    return m;
  }

  reglerVoix(m, i) {
    if (m.voix === i) return;
    m.voix = i; const k = VOIX[i].grain, t = new Float32Array(1025);
    for (let j = 0; j < 1025; j++) { const x = j / 512 - 1; t[j] = Math.tanh(x * k) / Math.tanh(k); }
    m.sat.curve = t;
  }

  /* v : vitesse (1 = 240 km/h) ; gaz : 0 à 1 ; volume final ; décalage Doppler */
  tourner(m, voix, v, gaz, volume, doppler, pan, dt, emballe = 0) {
    this.reglerVoix(m, voix);
    const V = VOIX[voix], t = this.c.currentTime;
    m.boite.change = false;
    const cible = Math.min(REGIME_MAX + 300, regimeMoteur(v, m.boite) + (v < 0.03 ? gaz * 1600 : 0) + emballe);
    m.rpm += (cible - m.rpm) * (1 - Math.exp(-dt * 14));
    if (m.boite.change && gaz > 0.3) m.coupure = 0.11;                      // coupure brève au passage de rapport
    m.coupure = Math.max(0, (m.coupure || 0) - dt);
    m.charge += ((m.coupure ? 0.1 : gaz) - m.charge) * (1 - Math.exp(-dt * 16));
    const r = m.rpm / REGIME_SON * V.hauteur * doppler, fort = 0.45 + 0.55 * m.rpm / REGIME_MAX;
    const regler = (p, x, k = 0.03) => p.setTargetAtTime(x, t, k);
    regler(m.src[0].playbackRate, r); regler(m.src[1].playbackRate, r); regler(m.src[2].playbackRate, Math.min(2.2, r * 1.08));
    regler(m.gs[0].gain, 0.15 + 0.85 * m.charge); regler(m.gs[1].gain, 0.75 * (1 - m.charge)); regler(m.gs[2].gain, V.grave * 0.6 * (1.15 - m.rpm / REGIME_MAX * 0.7));
    regler(m.bas.frequency, V.brillance * (0.3 + 0.7 * m.charge) * (0.45 + 0.55 * m.rpm / REGIME_MAX));
    regler(m.g.gain, volume * fort * (0.6 + 0.4 * m.charge), 0.05); regler(m.pan.pan, pan, 0.06);
  }

  /* e : situation du jeu à cet instant (voir decrireSon dans game.js) */
  maj(e, dt) {
    const t = this.c.currentTime, on = e.actif ? 1 : 0, g = (o, x, k = 0.08) => o.g.gain.setTargetAtTime(x * on, t, k), v = Math.min(1.25, e.v);
    this.tourner(this.joueur, e.voix, v, e.gaz, on * 0.34 * VOLUMES.moteur, 1, 0, dt, e.nitro ? 350 : e.vrille ? 900 : 0);

    // les trois voitures les plus proches, à gauche ou à droite
    this.autres.forEach((m, i) => {
      const a = e.autres[i];
      if (!a) { m.g.gain.setTargetAtTime(0, t, 0.15); return; }
      const d = Math.hypot(a.x, a.z, 1.5), dop = 1 + Math.max(-0.16, Math.min(0.16, (e.v - a.v) * 67 / 340 * Math.sign(a.z) * Math.min(1, Math.abs(a.z) / 6)));
      this.tourner(m, a.voix, a.v, a.gaz, on * 0.42 * VOLUMES.adversaires * Math.max(0, 1 / (1 + (d / 7) ** 1.5) - 0.02), dop, Math.max(-0.85, Math.min(0.85, a.x / (d + 2) * 1.4)), dt);
    });

    // pneus : freinage, virage serré, tête-à-queue (la pluie et la neige étouffent)
    const adherence = e.neige ? 0.2 : e.pluie ? 0.4 : 1, sec = e.horsRoute ? 0 : adherence;
    const glisse = Math.max(e.frein && v > 0.2 ? 0.55 + v * 0.3 : 0, e.vrille ? 0.9 : 0, Math.max(0, Math.min(1, (e.virage - 0.5) / 0.45)) * 0.6) * sec;
    g(this.pneus, glisse * 0.5 * VOLUMES.pneus, glisse > 0.05 ? 0.05 : 0.12); this.pneus.src.playbackRate.setTargetAtTime(0.82 + v * 0.22 + (e.vrille ? 0.08 : 0), t, 0.1);

    g(this.vent, v * v * 0.16 * VOLUMES.vent); this.vent.f.frequency.setTargetAtTime(260 + v * 900, t, 0.1);
    g(this.terre, (e.horsRoute ? 0.9 : 0.12) * Math.min(1, v * 1.6) * VOLUMES.vent);
    g(this.eau, e.pluie * v * 0.12 * VOLUMES.pluie);
    g(this.pluie1, (e.pluie ? 1.1 : 0) * VOLUMES.pluie, 0.5); g(this.pluie2, (e.pluie > 0.8 ? 0.85 : 0) * VOLUMES.pluie, 0.5);

    g(this.souffle, (e.nitro ? 0.22 : 0) * VOLUMES.nitro, 0.06);
    if (e.nitro && !this.nitro && on) this.jouer('souffle', 0.7 * VOLUMES.nitro, 1.1);
    this.nitro = e.nitro;

    // police : hurlement lent de loin, « yelp » rapide de près
    const p = e.police, d = p ? Math.hypot(p.x, p.z, 2) : 99, pv = p ? Math.max(0.05, 1 / (1 + (d / 16) ** 1.4)) * 0.75 * VOLUMES.sirene : 0, pres = p && d < 16;
    g(this.sirene, pres ? 0 : pv, 0.12); g(this.yelp, pres ? pv : 0, 0.12);
    if (p) for (const s of [this.sirene, this.yelp]) {
      s.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, p.x / (d + 3) * 1.4)), t, 0.1);
      s.src.playbackRate.setTargetAtTime(1 + Math.max(-0.08, Math.min(0.08, (e.v - p.v) * 67 / 340 * Math.sign(p.z))), t, 0.1);
    }
  }

  jouer(nom, volume, vitesse = 1, delai = 0, filtre = 0) {
    const c = this.c, s = c.createBufferSource(), g = c.createGain(), t = c.currentTime + delai;
    s.buffer = this.s[nom]; s.playbackRate.value = vitesse; g.gain.value = volume;
    let n = s;
    if (filtre) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filtre; n = n.connect(f); }
    n.connect(g).connect(this.sortie); s.start(t);
  }

  choc(force) {
    const f = Math.min(1, force), h = Math.random, un = (...l) => l[Math.floor(h() * l.length)], v = VOLUMES.chocs, hauteur = 1.12 - f * 0.34 + (h() - 0.5) * 0.16;
    if (f < 0.42) { this.jouer(un('petit1', 'petit2', 'petit3'), (0.35 + f) * v, hauteur); return; }
    this.jouer(un('tole1', 'tole2', 'tole3'), (0.7 + f * 0.7) * v, hauteur);
    this.jouer('sourd', (0.4 + f) * v, 0.8 - f * 0.2);
    if (f > 0.55) this.jouer(un('verre1', 'verre2', 'verre3'), (0.3 + f * 0.5) * v, 0.9 + h() * 0.2, 0.03 + h() * 0.05);
    if (f > 0.7) { this.jouer('casse', 0.9 * v, 0.8, 0.02); this.jouer(un('chute1', 'chute2'), 0.55 * v, 0.9 + h() * 0.2, 0.28 + h() * 0.25); }
  }

  /* Sons du combat, fabriqués à partir du bruit et des enregistrements */
  rafale(volume, pan, duree, type, f1, f2) {
    const c = this.c, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    s.buffer = this.bruit; f.type = type; f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + duree); f.Q.value = 0.8; p.pan.value = pan;
    g.gain.setValueAtTime(volume, t); g.gain.exponentialRampToValueAtTime(0.001, t + duree);
    s.connect(f).connect(g).connect(p).connect(this.sortie); s.start(t, Math.random() * 2, duree + 0.05);
  }
  effet(nom, v, pan = 0) {
    v *= VOLUMES.armes;
    if (nom === 'tir') { this.rafale(v * 0.9, pan, 0.09, 'lowpass', 5200, 320); this.rafale(v * 0.5, pan, 0.03, 'highpass', 2500, 1800); }
    else if (nom === 'missile') { this.rafale(v * 0.9, pan, 1.3, 'bandpass', 700, 2600); this.jouer('souffle', v * 0.9, 1.3); }
    else if (nom === 'explosion') { this.jouer('tonnerre', v * 2.4, 1.7, 0, 5000); this.jouer('sourd', v * 1.6, 0.55); this.jouer('tole2', v * 0.8, 0.75, 0.05); this.rafale(v * 1.1, pan, 0.7, 'lowpass', 1800, 90); }
    else if (nom === 'huile') this.rafale(v * 0.7, pan, 0.45, 'bandpass', 900, 260);
    else if (nom === 'herse') { this.jouer('petit2', v * 1.1, 0.8); this.rafale(v * 0.8, pan, 0.5, 'highpass', 2200, 5200); }
    else if (nom === 'bouclier') this.rafale(v * 0.5, pan, 0.8, 'bandpass', 400, 2400);
  }

  /* force 0..1 : proche = sec et fort, lointain = sourd */
  tonnerre(force, delai) { this.jouer('tonnerre', (0.7 + force * 2.4) * VOLUMES.tonnerre, 0.72 + force * 0.25, delai, 500 + force * force * 7000); }
}

/* Charge et décode les sons ; renvoie null si le fichier manque */
async function chargerSons(ctx) {
  if (!window.PACK?.sons) await new Promise((ok, non) => {
    const s = document.createElement('script'); s.src = 'ressources/sons.js'; s.onload = ok; s.onerror = () => non(new Error('sons absents')); document.head.append(s);
  });
  const p = window.PACK.sons, o = {};
  await Promise.all(Object.entries(p).map(async ([k, b]) => {
    const t = atob(b), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i);
    o[k] = await ctx.decodeAudioData(a.buffer);
  }));
  return o;
}
