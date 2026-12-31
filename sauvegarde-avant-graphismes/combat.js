'use strict';

/* =====================================================================
   MODE COMBAT : points de vie, armes, défenses, bonus et pièges

   RÉGLAGES : change ces valeurs pour équilibrer le jeu à ton goût
   ===================================================================== */
const COMBAT = {
  pvVoitures: [100, 85, 95, 140],      // Comète, Flèche, Puma, Titan
  pvAdversaire: 80, pvPolice: 110,
  pvParChoc: 15,                       // points perdus pour un choc de force 1
  balle: 4.5, balleEnnemie: 1.3, cadence: 9,      // dégâts d'une balle (la tienne, la leur), balles par seconde
  porteeBalle: 16000,                  // 326 unités = 1 mètre
  missile: 60, mine: 25, herse: 10, huile: 3,
  soin: 35, nitro: 0.5,                // croix verte ; part de la jauge de nitro
  dureeBouclier: 5, dureeHuile: 14, dureeCrevaison: 3,
  depart: { balles: 0, missiles: 0, huile: 0, boucliers: 0 },          // tout le monde commence sans rien
  bonus: { balles: 50, missiles: 1, huile: 1, boucliers: 1 },          // ce que donne chaque symbole
  retour: 1.5,                         // secondes avant qu'un bonus ramassé réapparaisse
  treve: 8,                            // secondes sans tirs ennemis au départ
  agressivite: { facile: 0.25, normal: 0.5, difficile: 0.85 },
  degatsRecus: { facile: 0.35, normal: 0.85, difficile: 1.15 },      // dégâts que TU subis selon le niveau
};

/* Ce qu'on trouve sur la route : [type, fréquence]. mine et herse sont des pièges */
const CASES = [['balles', 0.2], ['missiles', 0.12], ['huile', 0.1], ['boucliers', 0.12], ['nitro', 0.13], ['soin', 0.13], ['mine', 0.11], ['herse', 0.09]];
const PIEGE = { mine: true, herse: true };

const Combat = {
  cases: [], missiles: [], flaques: [], tirs: [], elimines: 0, mort: 0, alerte: 0,

  /* ---------- préparation ---------- */
  equiper(o, pv, sac) {
    o.pv = o.pvMax = pv; o.detruit = false;
    o.arm = { balles: 0, missiles: 0, huile: 0, boucliers: 0, ...sac, bouclier: 0, creve: 0, boost: 0, recharge: 0, rafale: 0, pause: 2 + Math.random() * 3, dAvant: o.d };
  },
  equiperPolice(p) { this.equiper(p, COMBAT.pvPolice, { balles: 999 }); },

  nouvellePartie() {
    this.missiles = []; this.flaques = []; this.tirs = []; this.elimines = 0; this.mort = 0; this.alerte = 0; this.cases = [];
    this.equiper(joueur, COMBAT.pvVoitures[choixVoiture], COMBAT.depart);
    for (const r of rivaux) this.equiper(r, COMBAT.pvAdversaire, COMBAT.depart);
    for (const p of policiers) this.equiperPolice(p);
    if (!combat) return;
    const tirer = () => { let t = Math.random(); for (const [k, f] of CASES) if ((t -= f) < 0) return k; return 'soin'; };
    // première rangée, juste après le départ : trois bonus au choix
    ['balles', 'boucliers', 'nitro'].forEach((type, i) => this.cases.push({ type, d: 110 * SEG, x: (i - 1) * 0.62, vide: 0 }));
    for (let s = 190; s < NB_SEG - 40; s += 60 + Math.floor(Math.random() * 45)) {
      const voies = [-0.62, 0, 0.62].sort(() => Math.random() - 0.5), n = Math.random() < 0.45 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        let type = tirer(); if (i && PIEGE[type] && PIEGE[this.cases[this.cases.length - 1].type]) type = 'soin';
        this.cases.push({ type, d: s * SEG, x: voies[i], vide: 0 });      // vide : secondes avant de réapparaître
      }
    }
  },

  /* ---------- points de vie ---------- */
  protege: o => combat && o.arm && o.arm.bouclier > 0,

  blesser(o, q, auteur) {
    if (!combat || o.detruit || this.protege(o) || etat !== 'course') return;
    if (o === joueur) q *= COMBAT.degatsRecus[niveau];
    o.pv = Math.max(0, o.pv - q);
    if (o.pv <= 0) this.detruire(o, auteur);
  },

  detruire(o, auteur) {
    o.detruit = true; o.pv = 0;
    for (const k in o.deg) o.deg[k] = Math.max(o.deg[k], 0.85);
    o.immunite = 0; accident(o, 0.95);
    this.exploser(o.d, o.x, 1.6);
    if (o === joueur) { this.mort = 2; annoncer('Voiture détruite !', 2); return; }
    if (o.police) { if (o.mode === 'poursuite') arreterPoursuite(o, 'Police éliminée !'); o.mode = 'stop'; if (auteur === joueur) this.elimines++; return; }
    if (auteur === joueur) { this.elimines++; annoncer(o.nom + ' : K.O. !', 1.6); } else annoncer(o.nom + ' est hors course', 1.4);
    if (rivaux.every(r => r.detruit)) terminer('survivant');
  },

  /* ---------- armes ---------- */
  vehicules() { return [joueur, ...rivaux, ...policiers.filter(p => p.mode !== 'absent')].filter(o => !o.detruit); },

  /* véhicule le plus proche devant "o", dans l'axe */
  viser(o, portee, largeur, liste) {
    let c = null, m = portee;
    for (const a of liste) { const dz = a.d - o.d; if (a !== o && dz > 500 && dz < m && Math.abs(a.x - o.x) < largeur) { m = dz; c = a; } }
    return c;
  },

  tirer(o, liste) {
    const A = o.arm;
    if (A.balles <= 0 || A.recharge > 0) return;
    A.balles--; A.recharge = 1 / COMBAT.cadence;
    const cible = this.viser(o, COMBAT.porteeBalle, o === joueur ? 0.2 : 0.17, o.police ? [joueur] : liste), loin = cible ? cible.d - o.d : COMBAT.porteeBalle;
    this.tirs.push({ d: o.d + 500, x: o.x + (Math.random() - 0.5) * 0.02, v: o.v + 62000, reste: Math.max(300, loin - 700), cx: cible ? cible.x + (Math.random() - 0.5) * 0.12 : o.x });
    this.bruit('tir', o, o === joueur ? 0.8 : 0.6);
    if (!cible) return;
    const touche = Math.random() < (o === joueur ? 0.92 : 0.6);
    if (!touche) return;
    if (this.protege(cible)) { Rendu.impact(cible, 'ar', 0.03, 0); return; }
    cible.deg.ar = Math.min(1, cible.deg.ar + 0.006);
    Rendu.impact(cible, 'ar', 0.03, 0);
    this.blesser(cible, o === joueur ? COMBAT.balle : COMBAT.balleEnnemie, o);
  },

  lancerMissile(o, liste) {
    const A = o.arm;
    if (A.missiles <= 0) return false;
    A.missiles--;
    const cible = this.viser(o, 34000, 1.6, o.police ? [joueur] : liste);
    this.missiles.push({ d: o.d + 900, x: o.x, v: o.v + 9000, cible, auteur: o, t: 0 });
    this.bruit('missile', o, 1);
    if (cible === joueur) { this.alerte = 2.5; annoncer('Missile ! Bouclier !', 1.4); }
    return true;
  },

  poserHuile(o) {
    if (o.arm.huile <= 0) return;
    o.arm.huile--;
    this.flaques.push({ d: o.d - 1000, x: o.x, t: 0, auteur: o });
    this.bruit('huile', o, 0.8);
  },

  activerBouclier(o) {
    if (o.arm.boucliers <= 0 || o.arm.bouclier > 0) return;
    o.arm.boucliers--; o.arm.bouclier = COMBAT.dureeBouclier;
    this.bruit('bouclier', o, 0.8);
  },

  exploser(d, x, taille) {
    Rendu.explosion(d, x, taille);
    this.bruit('explosion', { d, x }, Math.min(1.2, 0.7 * taille));
    secousse = Math.max(secousse, taille * Math.max(0, 0.8 - Math.abs(d - joueur.d) / 12000));
  },

  bruit(nom, o, volume) {
    const z = Math.abs(o.d - joueur.d) / 326, v = volume / (1 + (z / 14) ** 1.4);
    if (v > 0.03) son.effet(nom, v, Math.max(-0.8, Math.min(0.8, (o.x - joueur.x) * 1.2 * Math.min(1, 6 / (z + 1)))));
  },

  /* ---------- effets des cases et des pièges ---------- */
  ramasser(o, c) {
    const A = o.arm, moi = o === joueur;
    if (PIEGE[c.type]) {
      if (this.protege(o)) { c.vide = 14; this.exploser(c.d + Math.floor(o.d / LONGUEUR) * LONGUEUR, c.x, 0.5); return; }
      if (c.type === 'mine') { c.vide = 14; this.exploser(o.d, c.x, 1); this.blesser(o, COMBAT.mine); if (!o.detruit) accident(o, 0.6); if (moi) annoncer('Mine !', 1); } else {
        c.vide = 3; A.creve = COMBAT.dureeCrevaison; this.blesser(o, COMBAT.herse); Rendu.impact(o, 'av', 0.12, 0); this.bruit('herse', o, 0.9); if (moi) annoncer('Pneus crevés !', 1);
      }
      return;
    }
    c.vide = COMBAT.retour;
    if (c.type === 'nitro') { if (moi) o.nitro = Math.min(1, o.nitro + COMBAT.nitro); else A.boost = 2; }
    else if (c.type === 'soin') { o.pv = Math.min(o.pvMax, o.pv + COMBAT.soin); for (const k in o.deg) o.deg[k] *= 0.55; } else A[c.type] = Math.min(c.type === 'balles' ? 200 : 4, A[c.type] + COMBAT.bonus[c.type]);
    if (moi) { son.bip(c.type === 'soin' ? 780 : 620, 0.25); annoncer({ soin: '+' + COMBAT.soin + ' PV', nitro: '+' + COMBAT.nitro * 100 + ' % nitro', balles: '+' + COMBAT.bonus.balles + ' balles', missiles: '+' + COMBAT.bonus.missiles + ' missile', huile: '+' + COMBAT.bonus.huile + ' huile', boucliers: '+' + COMBAT.bonus.boucliers + ' bouclier' }[c.type], 0.9); }
  },

  /* ---------- adversaires et police ---------- */
  penser(r, dt, liste) {
    const A = r.arm, a = COMBAT.agressivite[niveau], h = Math.random;
    if (r.accident || temps < COMBAT.treve) return;
    A.pause -= dt;
    if (A.rafale > 0) { A.rafale -= dt; this.tirer(r, liste); } else if (A.pause <= 0 && this.viser(r, 14000, 0.17, r.police ? [joueur] : liste)) { A.rafale = 0.5 + h() * 0.8; A.pause = (2 + h() * 3) / a; }
    if (r.police) return;
    if (A.missiles && h() < 0.09 * a * dt && this.viser(r, 28000, 0.8, liste)) this.lancerMissile(r, liste);
    if (A.huile && h() < 0.35 * a * dt && liste.some(o => o !== r && r.d - o.d > 1500 && r.d - o.d < 8000 && Math.abs(o.x - r.x) < 0.3)) this.poserHuile(r);
    if (A.boucliers && !A.bouclier && (this.missiles.some(m => m.cible === r && r.d - m.d < 7000) && h() < 2.5 * a * dt || (r.pv < 35 && h() < 0.4 * a * dt))) this.activerBouclier(r);
    // va chercher les bonus, évite les pièges
    for (const c of this.cases) {
      if (c.vide > 0) continue;
      const dz = mod(c.d - r.d, LONGUEUR); if (dz > 9000) continue;
      const dx = c.x - r.x;
      if (PIEGE[c.type]) { if (Math.abs(dx) < 0.3 && h() < 3 * dt * (0.4 + a)) { r.cibleX = c.x > 0 ? c.x - 0.55 : c.x + 0.55; r.minuterie = Math.max(r.minuterie, 0.8); } } else if (Math.abs(dx) < 0.5 && h() < (c.type === 'soin' ? (r.pv < 50 ? 3 : 0.3) : A[c.type] ? 0.5 : 1.6) * dt) { r.cibleX = c.x; r.minuterie = Math.max(r.minuterie, 1); }
    }
  },

  /* ---------- 60 fois par seconde ---------- */
  maj(dt) {
    if (!combat) return;
    this.alerte = Math.max(0, this.alerte - dt);
    for (const c of this.cases) if (c.vide > 0) c.vide -= dt;
    if (this.mort > 0) { this.mort -= dt; if (this.mort <= 0) { terminer('detruit'); return; } }

    const liste = this.vehicules();
    for (const o of liste) {
      const A = o.arm;
      A.recharge = Math.max(0, A.recharge - dt); A.bouclier = Math.max(0, A.bouclier - dt); A.creve = Math.max(0, A.creve - dt); A.boost = Math.max(0, A.boost - dt);
      if (o === joueur) {
        if (!o.accident) {
          if (touches.tir) this.tirer(o, liste);
          if (touches.missile) this.lancerMissile(o, liste);
          if (touches.huile) this.poserHuile(o);
        }
        if (touches.bouclier) this.activerBouclier(o);
        touches.missile = touches.huile = touches.bouclier = false;
      } else if (!o.police || o.mode === 'poursuite') this.penser(o, dt, liste);
      if (etat !== 'course') return;

      if (o.d > A.dAvant && !(o.police && o.mode === 'gare')) {
        for (const c of this.cases) {
          if (c.vide > 0 || Math.floor((A.dAvant - c.d) / LONGUEUR) === Math.floor((o.d - c.d) / LONGUEUR)) continue;
          if (o.police && !PIEGE[c.type]) continue;
          if (Math.abs(o.x - c.x) < (c.type === 'herse' ? 0.36 : c.type === 'mine' ? 0.24 : 0.28)) this.ramasser(o, c);
          if (etat !== 'course') return;
        }
        for (const f of this.flaques) if (!f.fini && f.d > A.dAvant && f.d <= o.d && Math.abs(o.x - f.x) < 0.3 && !(f.auteur === o && f.t < 2) && !this.protege(o)) {
          f.fini = true; this.blesser(o, COMBAT.huile, f.auteur); if (!o.detruit) accident(o, 0.45); if (o === joueur) annoncer('Huile !', 1); this.bruit('huile', o, 0.8);
        }
      }
      A.dAvant = o.d;
    }

    for (const m of this.missiles) {
      m.t += dt; m.v = Math.min(VITESSE_MAX * 2.4, m.v + 9000 * dt); m.d += m.v * dt;
      if (m.cible && m.cible.detruit) m.cible = null;
      if (m.cible) m.x = approche(m.x, m.cible.x, 1.1 * dt);
      const c = liste.find(o => o !== m.auteur && !o.detruit && Math.abs(o.d - m.d) < 900 && Math.abs(o.x - m.x) < 0.22);
      if (c) {
        m.t = 99; this.exploser(c.d - 300, c.x, 1.1);
        if (!this.protege(c)) { c.deg.ar = Math.min(1, c.deg.ar + 0.4); Rendu.impact(c, 'ar', 0.6, 0); this.blesser(c, COMBAT.missile * (m.auteur === joueur ? 1 : 0.75), m.auteur); if (!c.detruit) accident(c, 0.7); }
        if (etat !== 'course') return;
      } else if (m.cible && m.d > m.cible.d + 1500) m.cible = null;
    }
    this.missiles = this.missiles.filter(m => m.t < 4);
    for (const f of this.flaques) f.t += dt;
    this.flaques = this.flaques.filter(f => f.t < COMBAT.dureeHuile && !f.fini);
    for (const b of this.tirs) { const p = b.v * dt; b.d += p; b.reste -= p - joueur.v * dt; b.x += (b.cx - b.x) * Math.min(1, dt * 14); }
    this.tirs = this.tirs.filter(b => b.reste > 0);
  },
};
