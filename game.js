'use strict';

/* =====================================================================
   1. RÉGLAGES : modifie ces valeurs pour changer le comportement du jeu
   ===================================================================== */
const TOURS_POSSIBLES = [1, 2, 3, 5, 10];      // choix proposés dans le menu
let NB_TOURS = 3;                 // valeur de départ, modifiable dans le menu
const VITESSE_MAX = 15000;        // unités par seconde (326 unités = 1 mètre)
const KMH_MAX = 250;              // vitesse affichée à VITESSE_MAX
const ACCELERATION = VITESSE_MAX * 0.15;     // poussée à l'arrêt : 0 à 100 km/h en 3 secondes environ
const FREINAGE = VITESSE_MAX / 2.6;          // 250 km/h -> 0 en 2,6 secondes
const DECELERATION = VITESSE_MAX / 9;        // pied levé : la voiture roule sur son élan
const RALENTI_VIRAGE = 0.045;                // les adversaires lèvent le pied dans les virages serrés
const FORCE_CENTRIFUGE = 0.31;    // plus haut = virages plus difficiles
const NITRO_BONUS = 1.22;
const PERTE_DEGATS = 0.08;        // vitesse perdue par une voiture détruite (0 = dégâts seulement visuels)
const RISQUE_ACCIDENT = 0.003;    // chance par seconde qu'un adversaire parte en tête-à-queue

const SEUIL_RADAR = 0.7;          // vitesse (part du maximum) qui déclenche la police : 0.7 = 175 km/h
const DUREE_POURSUITE = 18;       // secondes avant que la police abandonne

/* glisse : dérive en virage ; frein : efficacité du freinage ; allure : vitesse des adversaires */
const METEOS = {
  soleil: { glisse: 1,    frein: 1,    allure: 1 },
  pluie:  { glisse: 1.1,  frein: 0.8,  allure: 0.98 },
  orage:  { glisse: 1.18, frein: 0.72, allure: 0.965 },
};
const POLICE_VITESSE = { facile: 1.02, normal: 1.07, difficile: 1.12 };

const NIVEAUX = {                 // vitesse des adversaires (min, max)
  facile:    [0.74, 0.86],
  normal:    [0.84, 0.96],
  difficile: [0.89, 0.985],
};

const ADVERSAIRES = [
  { nom: 'Léa',    couleur: '#2f7de1', modele: 1 },
  { nom: 'Hugo',   couleur: '#f2b01e', modele: 0 },
  { nom: 'Mia',    couleur: '#26a269', modele: 2 },
  { nom: 'Tiana',  couleur: '#f4f4f0', modele: 0 },
  { nom: 'Rado',   couleur: '#8a4fd0', modele: 1 },
  { nom: 'Sofia',  couleur: '#ef7a29', modele: 2, habit: 'berline' },
  { nom: 'Karim',  couleur: '#2b2f38', modele: 3 },
];

/* Noms modifiables dans le menu « Noms des joueurs » (12 lettres au plus, comme sur la plaque) */
const NOMS_ORIGINE = ['Toi', ...ADVERSAIRES.map(a => a.nom)], LONGUEUR_NOM = 12;
let nomJoueur = 'Toi';

/* Voitures du joueur. 1 = valeur normale.
   vmax : vitesse de pointe     accel : accélération
   derive : glisse en virage (plus bas = tient mieux la route)
   herbe : ralentissement hors route (plus bas = mieux)
   notes : barres affichées dans le garage, sur 5 (vitesse, accélération, tenue de route) */
const VOITURES = [
  { nom: 'Comète', texte: 'Équilibrée, idéale pour débuter',
    vmax: 1,    accel: 1,    derive: 0.9,    herbe: 1,    notes: [4, 3, 3] },
  { nom: 'Flèche', texte: 'La plus rapide, mais lente à relancer après une erreur',
    vmax: 1.06, accel: 0.95, derive: 0.94, herbe: 1.1,  notes: [5, 2, 2] },
  { nom: 'Puma', texte: 'Petite et nerveuse, elle repart très vite',
    vmax: 0.95, accel: 1.22, derive: 0.95, herbe: 1,    notes: [3, 5, 2] },
  { nom: 'Titan', texte: "Le 4x4 : il s'accroche et craint peu l'herbe",
    vmax: 0.94, accel: 0.95, derive: 0.75, herbe: 0.35, notes: [2, 3, 5] },
];
const COULEURS = [
  ['Rouge', '#e0342b'], ['Bleu', '#1f5fd0'], ['Jaune', '#f5c518'],
  ['Vert', '#1f9d63'], ['Blanc', '#f1f2ef'], ['Noir', '#30343d'],
];

/* Géométrie de la route */
const SEG = 200;                  // longueur d'un segment
const DEMI_ROUTE = 2000;
const LARGEUR_VOITURE = 620;
const LONGUEUR_VOITURE = 1380;     // 326 unités = 1 mètre

/* =====================================================================
   2. OUTILS
   ===================================================================== */
const $ = id => document.getElementById(id);
const borne = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const melange = (a, b, t) => a + (b - a) * t;
const approche = (v, cible, pas) => v < cible ? Math.min(cible, v + pas) : Math.max(cible, v - pas);

function formatTemps(s) {
  const c = Math.round(s * 100);
  const m = Math.floor(c / 6000);
  return m + ':' + ((c % 6000) / 100).toFixed(2).padStart(5, '0');
}

/* Le stockage peut être bloqué par le navigateur : le jeu marche quand même */
function lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } }
function ecrire(cle, v) { try { localStorage.setItem(cle, v); } catch { /* ignoré */ } }

/* =====================================================================
   3. CIRCUIT
   ===================================================================== */
let segments = [], NB_SEG = 0, LONGUEUR = 0;   // remplis par chargerCircuit()

function ajouterRoute(entree, milieu, sortie, courbe, hauteur) {
  const y0 = segments.length ? segments[segments.length - 1].y2 : 0;
  const total = entree + milieu + sortie;
  const lisse = t => (1 - Math.cos(t * Math.PI)) / 2;
  for (let i = 0; i < total; i++) {
    let c = courbe;
    if (i < entree) c = courbe * (i / entree) ** 2;
    else if (i >= entree + milieu) c = courbe * (1 - lisse((i - entree - milieu) / sortie));
    segments.push({
      courbe: c,
      y1: melange(y0, hauteur, lisse(i / total)),
      y2: melange(y0, hauteur, lisse((i + 1) / total)),
      decors: [],
    });
  }
}

/* Chaque ligne de "trace" est un tronçon :
     [entrée, milieu, sortie, courbe (+ = droite, 6 = très serré), altitude finale]
   Le premier et le dernier tronçon doivent être droits et finir à l'altitude 0.
   "decors" : [type, largeur min, largeur max, fréquence] */
const CIRCUITS = [
  {
    id: 'collines', nom: 'Collines',
    ciel: ['#3f86c6', '#dcebf0'],
    herbe: ['#5f9e4c', '#569344'], bord: ['#f1f1ec', '#cc3229'],
    decors: [['sapin', 1100, 1600, 0.6], ['arbre', 1100, 1600, 0.28], ['buisson', 600, 600, 0.12]],
    trace: [
      [40, 60, 40,  0,    0], [40, 60, 40,  3,  900], [30, 30, 30,  0, 1800], [40, 70, 40, -4,  600],
      [30, 40, 30,  5,  600], [30, 40, 30, -5, 1500], [30, 70, 30,  0, 2800], [50, 90, 50,  4, 1200],
      [20, 30, 20,  0, 2000], [20, 30, 20,  0, 1000], [40, 60, 40, -6, 1000], [40, 80, 40,  2, 2200],
      [40, 60, 40, -3,  700], [40, 50, 40,  6,  300], [40, 80, 40,  0,    0],
    ],
  },
  {
    id: 'desert', nom: 'Désert',             // longues lignes droites, courbes rapides
    ciel: ['#d9773f', '#fbe3b5'],
    herbe: ['#dcb472', '#d5aa66'], bord: ['#f4ecd8', '#b8452c'],
    decors: [['cactus', 500, 800, 0.55], ['rocher', 700, 1500, 0.45]],
    trace: [
      [40, 100, 40, 0,   0], [60, 90, 60,  2, 400], [40, 110, 40,  0,  200], [60, 100, 60, -3,  200],
      [20, 25, 20,  0, 900], [20, 25, 20,  0, 100], [20, 25, 20,  0,  900], [20, 25, 20,  0,  100],
      [60, 110, 60, 3, 100], [40, 120, 40, 0, 700], [50, 60, 50, -5,  700], [50, 60, 50,  4,  300],
      [40, 100, 40, 0,   0],
    ],
  },
  {
    id: 'neige', nom: 'Montagne',            // grandes montées et virages serrés
    ciel: ['#7fa8cb', '#eef4f8'],
    herbe: ['#f3f6f9', '#e5ecf2'], bord: ['#d3352b', '#2a5fa8'],
    decors: [['sapinNeige', 1100, 1700, 0.8], ['rocherNeige', 600, 1200, 0.2]],
    trace: [
      [40, 50, 40,  0,    0], [40, 60, 40, -3, 1800], [30, 40, 30,  5, 2800], [30, 40, 30, -5, 3800],
      [30, 40, 30,  5, 4800], [40, 40, 40,  0, 6000], [40, 70, 40, -4, 5600], [20, 30, 20,  0, 6400],
      [40, 60, 40,  6, 5200], [40, 50, 40, -6, 4000], [40, 50, 40,  5, 2800], [30, 60, 30,  0, 1200],
      [40, 60, 40, -4,  800], [40, 40, 40,  3,  200], [40, 70, 40,  0,    0],
    ],
  },
  {
    id: 'ville', nom: 'Ville de nuit',       // plat, virages qui s'enchaînent
    ciel: ['#070d1f', '#4a3568'],
    herbe: ['#22313a', '#1e2c34'], bord: ['#e8e4da', '#e0a01e'],
    decors: [['immeuble1', 3000, 4400, 0.35], ['immeuble2', 3000, 4400, 0.35], ['immeuble3', 3000, 4400, 0.3]],
    ecart: 24, recul: 2.5, lampadaires: true,
    trace: [
      [40, 60, 40,  0,   0], [30, 40, 30,  5,   0], [20, 40, 20,  0,   0], [30, 40, 30,  5, 300],
      [30, 40, 30, -5, 300], [30, 70, 30,  0, 900], [40, 60, 40, -4,   0], [25, 25, 25,  4,   0],
      [25, 25, 25, -4,   0], [25, 25, 25,  4,   0], [30, 90, 30,  0,   0], [40, 60, 40, -6, 200],
      [30, 40, 30,  3, 500], [30, 50, 30,  6, 100], [40, 90, 40,  0,   0],
    ],
  },
  {
    id: 'miami', nom: 'Miami',               // longues avenues bordées de palmiers
    ciel: ['#3f86c6', '#dcebf0'],
    herbe: ['#bdb6a8', '#b3ac9e'], bord: ['#e9e6dc', '#cf5a3c'],
    decors: [['palmier', 1000, 1000, 1]], ecart: 22, recul: 1.2, lampadaires: true,
    trace: [
      [40, 170, 40, 0,   0], [50, 60, 50,  3,   0], [30, 170, 30,  0,  500], [50, 50, 50, -4,  500],
      [30, 130, 30, 0,   0], [40, 50, 40,  5,   0], [30, 60, 30,   0, 1100], [30, 60, 30,  0,    0],
      [50, 70, 50, -3,   0], [30, 150, 30, 0, 200], [40, 45, 40,  -5,  200], [40, 45, 40,  5,  200],
      [50, 80, 50,  2,   0], [40, 150, 40, 0,   0],
    ],
  },
];
let circuit = CIRCUITS[0];

/* Largeur "solide" de chaque décor ; absent = on passe au travers */
const SOLIDE = {
  flecheD: 0.45, flecheG: 0.45, sapin: 0.12, arbre: 0.12, sapinNeige: 0.12, cactus: 0.18,
  rocher: 0.42, rocherNeige: 0.42, lampeG: 0.04, lampeD: 0.04, palmier: 0.05,
};

function chargerCircuit(i) {
  circuit = CIRCUITS[i];
  segments = [];
  for (const t of circuit.trace) ajouterRoute(...t);
  NB_SEG = segments.length;
  LONGUEUR = NB_SEG * SEG;

  /* Décor : même graine à chaque partie, donc circuit identique */
  let graine = 7;
  const hasard = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
  for (let n = 6; n < NB_SEG; n++) {
    const s = segments[n];
    if (Math.abs(s.courbe) > 2.5 && n % 12 === 0) {
      const cote = s.courbe > 0 ? -1 : 1;    // à l'extérieur du virage
      s.decors.push({ type: s.courbe > 0 ? 'flecheD' : 'flecheG', x: cote * 1.35, l: 520 });
    } else if (n % (circuit.ecart || 4) === 0) for (const cote of circuit.recul ? [-1, 1] : [hasard() < 0.5 ? -1 : 1]) {
      let tirage = hasard(), k = 0;
      while (k < circuit.decors.length - 1 && tirage >= circuit.decors[k][3]) tirage -= circuit.decors[k++][3];
      const [type, min, max] = circuit.decors[k];
      const l = min + hasard() * (max - min);
      // "recul" : bord intérieur imposé (immeubles alignés le long de la rue)
      const x = circuit.recul ? circuit.recul + l / 2 / DEMI_ROUTE + hasard() * (type === 'palmier' ? 0.05 : 0.3) : 1.72 + hasard() * 3.4;
      s.decors.push({ type, x: cote * x, l });
    }
    if (circuit.lampadaires && n % 24 === 6) {
      s.decors.push({ type: 'lampeG', x: -1.25, l: 1100 }, { type: 'lampeD', x: 1.25, l: 1100 });
    }
  }
  segments[0].decors.push({ type: 'portique', x: 0, l: 5000 });
}

/* =====================================================================
   4. SON
   ===================================================================== */
const son = {
  ctx: null, muet: lire('course-muet') === '1',
  demarrer() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.sortie = c.createGain();
    this.sortie.gain.value = this.muet ? 0 : 0.5;
    this.sortie.connect(c.destination);
    // moteur : deux oscillateurs filtrés
    this.moteurGain = c.createGain(); this.moteurGain.gain.value = 0;
    const filtre = c.createBiquadFilter(); filtre.type = 'lowpass'; filtre.frequency.value = 700;
    this.osc = ['sawtooth', 'square'].map(type => {
      const o = c.createOscillator(); o.type = type; o.connect(filtre); o.start(); return o;
    });
    filtre.connect(this.moteurGain).connect(this.sortie);
    // bruit pour les chocs
    this.bruit = c.createBuffer(1, c.sampleRate * 0.4, c.sampleRate);
    const d = this.bruit.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    // vrais enregistrements : ils remplacent les sons fabriqués dès qu'ils sont prêts
    chargerSons(c).then(s => { this.vrai = new SonVrai(c, this.sortie, s); this.moteur(0, false); this.ambiance(0, 0); }).catch(e => console.warn(e.message));
  },
  moteur(ratio, actif) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rapport = ratio < 0.98 ? (ratio * 5) % 1 : 0.95;   // imite les vitesses
    const f = 48 + ratio * 60 + rapport * 45;
    this.osc[0].frequency.setTargetAtTime(f, t, 0.05);
    this.osc[1].frequency.setTargetAtTime(f / 2, t, 0.05);
    this.moteurGain.gain.setTargetAtTime(actif ? 0.16 : 0, t, 0.08);
  },
  /* Sirène à deux tons, pluie en boucle : le volume suit la situation */
  ambiance(sirene, pluie) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    if (!this.sireneGain) {
      const o = c.createOscillator(), f = c.createBiquadFilter(), lfo = c.createOscillator(), k = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = 507; lfo.type = 'square'; lfo.frequency.value = 0.9; k.gain.value = 72;
      f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
      this.sireneGain = c.createGain(); this.sireneGain.gain.value = 0;
      lfo.connect(k).connect(o.frequency); o.connect(f).connect(this.sireneGain).connect(this.sortie); o.start(); lfo.start();
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.long = b;
      const s = c.createBufferSource(), p = c.createBiquadFilter(); s.buffer = b; s.loop = true; p.type = 'highpass'; p.frequency.value = 1400;
      this.pluieGain = c.createGain(); this.pluieGain.gain.value = 0;
      s.connect(p).connect(this.pluieGain).connect(this.sortie); s.start();
    }
    this.sireneGain.gain.setTargetAtTime(sirene * 0.3, t, 0.15);
    this.pluieGain.gain.setTargetAtTime(pluie * 0.13, t, 0.4);
  },
  tonnerre(force, delai) {
    if (this.vrai) { this.vrai.tonnerre(force, delai); return; }
    if (!this.ctx || !this.long) return;
    const c = this.ctx, t = c.currentTime + delai, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.long; s.loop = true; s.playbackRate.value = 0.5; f.type = 'lowpass';
    f.frequency.setValueAtTime(650 * force, t); f.frequency.exponentialRampToValueAtTime(60, t + 2.8);
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(1.5 * force, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.5 * force, t + 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
    s.connect(f).connect(g).connect(this.sortie); s.start(t); s.stop(t + 3.3);
  },
  /* Sons du combat : tir, missile, explosion, huile, herse, bouclier */
  effet(nom, volume, pan) {
    if (!this.ctx) return;
    if (this.vrai) this.vrai.effet(nom, volume, pan); else if (nom === 'explosion') this.choc(1); else if (nom !== 'tir') this.bip(300, 0.15);
  },
  bip(freq, duree) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.35, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duree);
    o.connect(g).connect(this.sortie);
    o.start(); o.stop(c.currentTime + duree);
  },
  choc(force = 1) {
    if (!this.ctx) return;
    if (this.vrai) { this.vrai.choc(force); return; }
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.bruit; s.playbackRate.value = 1.3 - Math.min(1, force) * 0.7;
    g.gain.value = Math.min(1.3, 0.3 + force);
    s.connect(g).connect(this.sortie); s.start();
    if (force > 0.5) {                       // coup sourd de la carrosserie
      const o = c.createOscillator(), k = c.createGain();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
      k.gain.setValueAtTime(0.9, t); k.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(k).connect(this.sortie); o.start(); o.stop(t + 0.3);
    }
  },
  basculer() {
    this.muet = !this.muet;
    ecrire('course-muet', this.muet ? '1' : '0');
    if (this.ctx) this.sortie.gain.value = this.muet ? 0 : 0.5;
  },
};

/* =====================================================================
   5. ÉTAT DE LA PARTIE
   ===================================================================== */
let etat = 'menu';                // menu, decompte, course, pause, fini
let niveau = NIVEAUX[lire('course-niveau')] ? lire('course-niveau') : 'normal';
const indice = (cle, liste) => liste[lire(cle)] ? Number(lire(cle)) : 0;
let choixVoiture = indice('course-voiture', VOITURES);
let choixCouleur = indice('course-couleur', COULEURS);
let meteo = METEOS[lire('course-meteo')] ? lire('course-meteo') : 'soleil';
let avecPolice = lire('course-police') !== '0';
let combat = lire('course-combat') !== '0';
let policiers = [], prise = 0;      // prise : jauge d'arrestation, de 0 à 1
let choixCircuit = indice('course-circuit', CIRCUITS);
let joueur, rivaux, temps, decompte, tourAffiche, finAnnonce, secousse;
let modeTactile = matchMedia('(pointer: coarse)').matches;
const touches = { gauche: false, droite: false, gaz: false, frein: false, nitro: false, tir: false, missile: false, huile: false, bouclier: false };

/* État d'une voiture neuve. Dégâts de 0 (intact) à 1 (détruit) par zone */
const neuve = () => ({
  deg: { av: 0, ar: 0, g: 0, d: 0, toit: 0 }, sale: 0,
  accident: null, vrille: 0, tonneau: 0, saut: 0, immunite: 0, frotte: 0, detruit: false,
});
const usure = o => Math.min(1, (o.deg.av * 1.2 + o.deg.ar * 0.6 + (o.deg.g + o.deg.d) * 0.4 + o.deg.toit * 0.5) / 2.2);

/* "d" = distance totale parcourue ; la ligne de départ est à d = 0 */
function nouvellePartie() {
  const grille = i => ({ d: -900 - i * 900, x: i % 2 ? 0.4 : -0.4 });
  const [min, max] = NIVEAUX[niveau];
  rivaux = ADVERSAIRES.map((a, i) => ({
    ...a, ...grille(i),
    v: 0, cibleX: i % 2 ? 0.4 : -0.4, minuterie: 2 + Math.random() * 3,
    allure: melange(max, min, i / (ADVERSAIRES.length - 1)),
    fin: null, penche: 0, ...neuve(),
  }));
  joueur = { ...grille(ADVERSAIRES.length), v: 0, nitro: 0, enNitro: false, penche: 0, frein: false, fin: null, ...neuve() };
  policiers = avecPolice ? (niveau === 'difficile' ? [0.3, 0.75] : [0.3]).map(f => garer({ nom: 'Police', police: true }, f * LONGUEUR)) : [];
  prise = 0;
  temps = 0; decompte = 3.99; tourAffiche = 1; finAnnonce = 0; secousse = 0;
  Combat.nouvellePartie();
}

/* Un record par circuit et par difficulté (Collines garde les anciens records) */
function cleRecord() {
  return 'course-record-v2-' + (NB_TOURS === 3 ? '' : NB_TOURS + 'tours-') + (combat ? 'combat-' : '') + (choixCircuit ? circuit.id + '-' : '') + niveau;
}

function classement() {
  return 1 + rivaux.filter(r => r.detruit ? false : r.fin !== null ? (joueur.fin === null || r.fin < joueur.fin) : r.d > joueur.d).length;
}

/* =====================================================================
   6. MISE À JOUR (60 fois par seconde)
   ===================================================================== */
function annoncer(texte, duree = 1.5) { $('annonce').textContent = texte; $('annonce').classList.toggle('petit', texte.length > 8); finAnnonce = duree; }

function mettreAJour(dt) {
  if (finAnnonce > 0 && (finAnnonce -= dt) <= 0) $('annonce').textContent = '';
  secousse = Math.max(0, secousse - dt * 3);

  if (etat === 'decompte') {
    const avant = Math.floor(decompte);
    decompte -= dt;
    const n = Math.floor(decompte);
    if (n !== avant || !$('annonce').textContent) {
      if (n > 0) { annoncer(String(n), 2); son.bip(440, 0.25); }
      else { annoncer('Partez !', 1); son.bip(880, 0.6); etat = 'course'; }
    }
    return;
  }
  if (etat !== 'course' && etat !== 'fini') return;

  temps += dt;
  deplacerJoueur(dt);
  deplacerRivaux(dt);
  majPolice(dt);
  if (etat === 'course') Combat.maj(dt);
  if (etat === 'course') {
    collisions();
    const tour = Math.floor(joueur.d / LONGUEUR) + 1;
    if (joueur.d >= NB_TOURS * LONGUEUR && !joueur.detruit) terminer();
    else if (tour > tourAffiche) {
      tourAffiche = tour;
      annoncer(tour === NB_TOURS ? 'Dernier tour' : 'Tour ' + tour);
      son.bip(660, 0.4);
    }
  }
}

/* --- Police ---
   gare : au bord de la route, attend un excès de vitesse
   poursuite : te rattrape, te bouscule et te bloque
   stop : a abandonné ou est trop abîmée */
function garer(p, d) {
  return Object.assign(p, neuve(), { d, x: Math.random() < 0.5 ? -1.3 : 1.3, v: 0, mode: 'gare', penche: 0, frein: false, temps: 0, loin: 0, cote: 1 });
}

function arreterPoursuite(p, texte) {
  p.mode = 'stop';
  if (!policiers.some(q => q.mode === 'poursuite')) { prise = 0; annoncer(texte, 2); son.bip(880, 0.3); }
}

function majPolice(dt) {
  const j = joueur;
  let menace = false;
  const dejaSuivi = policiers.some(p => p.mode === 'poursuite');
  for (const p of policiers) {
    if (p.mode === 'absent') continue;                    // plus de patrouille en fin de course
    const ecart = j.d - p.d;                              // > 0 : la police est derrière
    if (majAccident(p, dt)) {
      p.d += p.v * dt;
      if (p.mode === 'poursuite' && !combat && usure(p) > 0.3) arreterPoursuite(p, 'Police hors service !');
      continue;
    }
    if (p.mode === 'gare') {
      if (etat === 'course' && ecart > 0 && ecart < 3000 && j.v > VITESSE_MAX * SEUIL_RADAR && !dejaSuivi) {
        p.mode = 'poursuite'; p.temps = p.loin = 0; p.cote = Math.random() < 0.5 ? -1 : 1;
        annoncer('Police !', 1.6);
      } else if (ecart > 20000) replacer(p);
      continue;
    }
    if (p.mode === 'stop' || etat === 'fini') {
      p.v = approche(p.v, 0, DECELERATION * 1.5 * dt);
      p.x = approche(p.x, p.x < 0 ? -1.3 : 1.3, 0.4 * dt * Math.min(1, p.v / 3000));
      p.d += p.v * dt; p.frein = p.v > 100; p.penche = 0;
      if (ecart > 40000) replacer(p);
      continue;
    }

    p.temps += dt;
    const vmax = VITESSE_MAX * (ecart > 5000 ? 1.18 : POLICE_VITESSE[niveau]) * (1 - 0.2 * usure(p));
    let cible = ecart > 0 ? j.v + 300 + ecart * 0.5 : j.v * 0.97 + ecart * 0.3;
    cible = borne(cible, VITESSE_MAX * 0.05, vmax);
    // se place sur le côté, puis donne des coups d'aile
    const pousse = Math.abs(ecart) < 1900 && Math.sin(p.temps * 1.5) > 0.6;
    let x = pousse ? j.x : j.x + p.cote * 0.42;
    if (Math.abs(x) > 0.95) { p.cote *= -1; x = borne(x, -0.95, 0.95); }
    if (ecart < -1700 && niveau === 'difficile') x = j.x;                           // devant toi : te barre la route
    for (const r of rivaux) {
      const dz = r.d - p.d, dx = r.x - p.x;
      if (dz > 0 && dz < 4500 && Math.abs(dx) < 0.36 && r.v < p.v) x = r.x > 0 ? r.x - 0.5 : r.x + 0.5;
      if (Math.abs(dz) < LONGUEUR_VOITURE && Math.abs(dx) < 0.3) { r.x += Math.sign(dx || 1) * 0.6 * dt; r.cibleX = r.x; p.x -= Math.sign(dx || 1) * 0.6 * dt; }
    }
    const avant = p.x;
    p.x = approche(p.x, x, 1.0 * Math.min(1, p.v / 5000) * dt);
    p.penche = Math.sign(Math.round((p.x - avant) / dt * 3));
    p.frein = cible < p.v * 0.93;
    p.v = approche(p.v, cible, (p.frein ? FREINAGE : poussee(p.v, vmax * 1.05) * 3.2) * dt);
    p.d += p.v * dt;

    p.loin = ecart > 24000 ? p.loin + dt : 0;
    if (Math.abs(ecart) < 5000) menace = true;
    if (p.loin > 3) arreterPoursuite(p, 'Police semée !');
    else if (p.temps > DUREE_POURSUITE) arreterPoursuite(p, 'La police abandonne');
  }
  if (etat !== 'course') return;
  prise = borne(prise + (menace && j.v < VITESSE_MAX * 0.25 ? dt / 3 : -dt / 2), 0, 1);
  if (prise >= 1) terminer(true);
}

/* Une nouvelle patrouille attend plus loin, sauf en toute fin de course */
function replacer(p) {
  const d = joueur.d + LONGUEUR * (0.6 + Math.random() * 0.35);
  garer(p, d);
  Combat.equiperPolice(p);
  if (d > NB_TOURS * LONGUEUR - 15000) { p.mode = 'absent'; p.d = -1e7; }
}

/* Poussée du moteur : forte au démarrage, elle s'épuise contre l'air à haute vitesse */
const poussee = (v, vmax) => ACCELERATION * Math.max(0.03, 1 - Math.pow(Math.max(0, v) / Math.max(500, vmax), 1.7));

/* --- Dégâts et accidents --- */
function abimer(o, zone, force, cote = 0) {
  if (Combat.protege(o)) { Rendu.impact(o, zone, 0.05, cote); return; }      // le bouclier absorbe tout
  o.deg[zone] = Math.min(1, o.deg[zone] + force);
  Rendu.impact(o, zone, force, cote);
  Combat.blesser(o, force * COMBAT.pvParChoc);
}

/* force 0..1 : tête-à-queue, ou tonneau si le choc est très violent */
function accident(o, force, sens) {
  if (o.accident) return;
  const tonneau = force > 0.82;
  o.accident = { t: 0, duree: tonneau ? 1.7 : 0.9 + force * 0.6, tonneau, sens: sens || (Math.random() < 0.5 ? -1 : 1) };
  if (tonneau) { o.deg.toit = Math.min(1, o.deg.toit + 0.6); o.deg.g = Math.min(1, o.deg.g + 0.3); o.deg.d = Math.min(1, o.deg.d + 0.3); }
}

function majAccident(o, dt) {
  o.immunite = Math.max(0, o.immunite - dt);
  o.frotte = Math.max(0, o.frotte - dt);
  const a = o.accident;
  if (!a) return false;
  a.t += dt;
  const p = Math.min(1, a.t / a.duree), tour = p * p * (3 - 2 * p) * Math.PI * 2 * a.sens;
  o.vrille = a.tonneau ? Math.sin(p * Math.PI) * 0.7 * a.sens : tour;
  o.tonneau = a.tonneau ? tour : 0;
  o.saut = a.tonneau ? Math.abs(Math.sin(p * Math.PI * 2)) * (1 - p) * 1.7 : 0;
  o.v = Math.max(VITESSE_MAX * 0.1, o.v - VITESSE_MAX * 0.42 * dt);
  o.x = approche(o.x, borne(o.x, -0.75, 0.75), 0.75 * dt);      // glisse vers la route
  if (p >= 1) { o.accident = null; o.vrille = o.tonneau = o.saut = 0; o.immunite = 1.2; }
  return true;
}

function deplacerJoueur(dt) {
  const j = joueur, modele = VOITURES[choixVoiture];
  const horsControle = majAccident(joueur, dt);
  const auto = etat === 'fini';   // après l'arrivée, la voiture ralentit seule
  const gaz = !auto && !horsControle && (touches.gaz || modeTactile) && !touches.frein;
  const frein = auto || (touches.frein && !horsControle);
  const dir = auto || horsControle ? 0 : (touches.droite ? 1 : 0) - (touches.gauche ? 1 : 0);
  const ratio = j.v / VITESSE_MAX;
  const courbe = segments[Math.floor(mod(j.d, LONGUEUR) / SEG) % NB_SEG].courbe;

  // nitro : il faut 10 % de réserve pour la déclencher
  j.enNitro = gaz && touches.nitro && j.nitro > (j.enNitro ? 0 : 0.1);
  j.nitro = borne(j.nitro + (j.enNitro ? -0.3 : combat ? 0 : 0.05) * dt, 0, 1);      // en combat, la nitro se ramasse

  const vmax = VITESSE_MAX * modele.vmax * (1 - PERTE_DEGATS * usure(j)) * (combat && j.arm.creve ? 0.7 : 1) * (j.enNitro ? NITRO_BONUS : 1);
  if (frein) j.v -= (auto ? DECELERATION : FREINAGE * METEOS[meteo].frein) * dt;
  else if (gaz && j.v <= vmax) j.v = Math.min(vmax, j.v + poussee(j.v, vmax) * modele.accel * (j.enNitro ? 2.6 : 1) * dt);
  else if (!horsControle) j.v -= DECELERATION * (0.35 + ratio * ratio) * dt;

  // hors de la route : l'herbe freine
  const horsRoute = Math.abs(j.x) > 1.02;
  if (horsRoute && j.v > VITESSE_MAX * 0.3) j.v -= VITESSE_MAX * 0.75 * modele.herbe * dt;
  j.v = Math.max(0, j.v);

  if (horsControle) { /* la voiture glisse toute seule */ }
  else if (auto) j.x = approche(j.x, 0, dt * 0.5 * ratio);
  else {
    j.x += dir * 2 * Math.min(1, ratio * 1.5) * dt;
    j.x -= 2 * ratio * ratio * courbe * FORCE_CENTRIFUGE * modele.derive * METEOS[meteo].glisse * dt;
  }
  j.x = borne(j.x, -2.4, 2.4);
  j.penche = dir;
  j.frein = frein;
  j.horsRoute = horsRoute;
  if (horsRoute) j.sale = Math.min(1, j.sale + ratio * 0.35 * dt);
  const avant = j.d;
  j.d += j.v * dt;

  // choc contre le décor
  if (Math.abs(j.x) > 1.1 && j.v > VITESSE_MAX * 0.15 && !horsControle && !j.immunite) {
    for (let s = Math.floor(avant / SEG) + 1; s <= Math.floor(j.d / SEG); s++) {
      for (const o of segments[mod(s, NB_SEG)].decors) {
        if (!SOLIDE[o.type]) continue;
        const demi = o.l * SOLIDE[o.type] + LARGEUR_VOITURE * 0.45;
        if (Math.abs(o.x - j.x) * DEMI_ROUTE < demi) {
          const force = Math.min(1, j.v / VITESSE_MAX), cote = o.x > j.x ? 1 : -1;
          secousse = 1; son.choc(1);
          abimer(j, 'av', 0.2 + force * 0.45, cote);
          abimer(j, cote > 0 ? 'd' : 'g', force * 0.3, cote);
          j.v *= force > 0.45 ? 0.45 : 0.2;
          j.x -= cote * 0.25;
          if (force > 0.45) accident(j, force, -cote);
          return;
        }
      }
    }
  }
}

function deplacerRivaux(dt) {
  const tous = etat === 'fini' ? rivaux : [...rivaux, joueur];
  for (const r of rivaux) {
    if (r.detruit) {                                    // épave : glisse sur le bas-côté
      if (!majAccident(r, dt)) { r.v = approche(r.v, 0, FREINAGE * 0.5 * dt); r.x = approche(r.x, r.x < 0 ? -1.3 : 1.3, 0.5 * dt * Math.min(1, r.v / 2500)); }
      r.d += r.v * dt; r.frein = false; r.penche = 0; continue;
    }
    if (majAccident(r, dt)) {
      r.frein = false; r.penche = 0;
      r.d += r.v * dt;
      if (r.fin === null && r.d >= NB_TOURS * LONGUEUR) r.fin = temps;
      continue;
    }
    if (etat === 'course' && temps > 6 && Math.random() < RISQUE_ACCIDENT * dt) {
      const s = Math.random() < 0.5 ? -1 : 1;
      abimer(r, s > 0 ? 'd' : 'g', 0.3, s); accident(r, 0.6, s);
    }
    const courbe = segments[Math.floor(mod(r.d, LONGUEUR) / SEG) % NB_SEG].courbe;
    let cible = VITESSE_MAX * r.allure * METEOS[meteo].allure * (combat && r.arm.creve ? 0.7 : combat && r.arm.boost > 0 ? 1.15 : 1);
    const devant = segments[Math.floor(mod(r.d + r.v * 0.35, LONGUEUR) / SEG) % NB_SEG].courbe;
    cible *= 1 - Math.max(0, Math.max(Math.abs(courbe), Math.abs(devant)) - 2) * RALENTI_VIRAGE;
    // léger équilibrage pour garder la course serrée
    const ecart = r.d - joueur.d;
    if (ecart > 9000) cible *= combat ? 0.92 : 0.95; else if (ecart < (combat ? -5000 : -9000)) cible *= combat ? 1.1 : 1.04;   // le combat garde tout le monde groupé
    if (r.fin !== null) cible *= 0.6;

    if ((r.minuterie -= dt) <= 0) {
      r.cibleX = Math.random() * 1.3 - 0.65;
      r.minuterie = 3 + Math.random() * 4;
    }
    for (const a of tous) {
      if (a === r) continue;
      const dz = a.d - r.d, dx = a.x - r.x;
      if (dz > 0 && dz < 4200 && Math.abs(dx) < 0.36 && a.v < cible) {
        r.cibleX = a.x > 0 ? a.x - 0.5 : a.x + 0.5;      // dépasse par le côté libre
        r.minuterie = Math.max(r.minuterie, 1);
        if (dz < 1900) cible = Math.min(cible, a.v * 0.97);
      }
    }
    // deux adversaires côte à côte s'écartent
    for (const a of rivaux) {
      const dx = r.x - a.x;
      if (a !== r && Math.abs(a.d - r.d) < LONGUEUR_VOITURE && Math.abs(dx) < 0.34) r.cibleX = r.x + (dx > 0 || (dx === 0 && r.d > a.d) ? 0.3 : -0.3);
    }
    const avantX = r.x;
    r.x = approche(r.x, borne(r.cibleX, -0.8, 0.8), 0.7 * (r.v / VITESSE_MAX) * dt);
    r.penche = Math.sign(Math.round((r.x - avantX) / dt * 4));
    r.frein = cible < r.v * 0.93;
    r.v = approche(r.v, cible, (r.frein ? FREINAGE : poussee(r.v, cible * 1.08) * (combat && r.arm.boost > 0 ? 2.4 : 1.05)) * dt);
    r.d += r.v * dt;
    if (r.fin === null && r.d >= NB_TOURS * LONGUEUR) r.fin = temps;
  }
}

function collisions() {
  const j = joueur, demi = LARGEUR_VOITURE / DEMI_ROUTE * 0.92;
  if (j.detruit) return;
  for (const r of [...rivaux, ...policiers]) {
    if (r.detruit) continue;
    const dz = r.d - j.d, dx = r.x - j.x;
    if (Math.abs(dz) >= LONGUEUR_VOITURE || Math.abs(dx) >= demi) continue;
    const cote = dx >= 0 ? 1 : -1;
    const largeur = (demi - Math.abs(dx)) * DEMI_ROUTE, longueur = LONGUEUR_VOITURE - Math.abs(dz);
    if (largeur < longueur) {                           // contact par le côté
      if (!j.frotte) {                                  // tôle contre tôle
        const f = 0.05 + Math.abs(j.v - r.v) / VITESSE_MAX * 0.35 + Math.min(0.1, largeur / 2500);
        abimer(j, cote > 0 ? 'd' : 'g', f, cote); abimer(r, cote > 0 ? 'g' : 'd', f, -cote);
        secousse = Math.max(secousse, 0.2 + f); son.choc(0.25 + f); j.frotte = 0.35;
        if (r.mode === 'poursuite' && !j.immunite && Math.random() < 0.07) accident(j, 0.5, -cote);
        if (f > 0.17) accident(r, 0.5, cote);           // touché trop fort : il part en tête-à-queue
      }
      const e = largeur / DEMI_ROUTE / 2 + 0.004;
      j.x -= cote * e; r.x += cote * e; r.cibleX = r.x + cote * 0.1;
    } else if (dz > 0) {                                // le joueur percute
      const f = (j.v - r.v) / VITESSE_MAX;
      if (f > 0.04) {
        secousse = 0.4 + f; son.choc(0.4 + f);
        abimer(j, 'av', f * 0.9, 0); abimer(r, 'ar', f * 1.1, 0);
        if (f > 0.3) accident(r, 0.6);
        if (f > 0.5) accident(j, 0.5);
      }
      if (j.v > r.v) {
        const avant = j.v;
        j.v = Math.max(r.v * 0.8, avant * 0.3); r.v = Math.max(r.v * 1.03, avant * 0.35);   // une voiture arrêtée est poussée
      }
      if (r.v < 4000) j.x -= cote * 0.02;                // et on la contourne, sans rester bloqué
      j.d = r.d - LONGUEUR_VOITURE;
    } else {                                            // le joueur est percuté
      const f = (r.v - j.v) / VITESSE_MAX;
      if (f > 0.04 && !j.frotte) { abimer(j, 'ar', f * 0.8, 0); abimer(r, 'av', f * 0.7, 0); son.choc(0.3 + f); secousse = 0.3 + f; j.frotte = 0.35; }
      if (r.v > j.v) r.v = j.v * 0.8;
      r.d = j.d - LONGUEUR_VOITURE;
    }
  }
}

/* raison : rien = ligne d'arrivée, true = arrêté par la police, 'detruit', 'survivant' */
function terminer(raison = false) {
  const arrete = raison === true || raison === 'detruit', survivant = raison === 'survivant';
  joueur.fin = temps;
  etat = 'fini';
  annoncer('');
  const place = survivant ? 1 : classement();
  const cle = cleRecord();
  const ancien = parseFloat(lire(cle));
  const record = !arrete && !survivant && !(ancien <= temps);
  if (record) ecrire(cle, String(temps));

  $('f-titre').textContent = raison === 'detruit' ? 'Game over' : survivant ? 'Dernier survivant !' : arrete ? 'Arrêté !' : place === 1 ? 'Victoire !' : place + 'e place';
  $('f-texte').textContent = raison === 'detruit' ? "Ta voiture n'a plus de points de vie. Ramasse les croix vertes et garde un bouclier." : survivant ? 'Tu as éliminé tous tes adversaires.' : arrete ? "La police t'a coincé. Garde de la vitesse pour lui échapper." : 'Ton temps : ' + formatTemps(temps) +
    (record ? ' (nouveau record)' : ' · Record : ' + formatTemps(ancien));
  if (combat && Combat.elimines) $('f-texte').textContent += ' · Éliminations : ' + Combat.elimines;

  // temps estimé pour les voitures encore en course
  const lignes = rivaux.map(r => ({
    nom: r.nom,
    fin: r.detruit ? 'Détruit' : '',
    t: r.detruit ? 1e9 - r.d : r.fin ?? temps + (NB_TOURS * LONGUEUR - r.d) / (VITESSE_MAX * r.allure),
  }));
  lignes.push({ nom: nomJoueur, t: arrete ? Infinity : survivant ? 0 : temps, fin: raison === 'detruit' ? 'Détruit' : arrete ? 'Arrêté' : survivant ? 'Survivant' : '', moi: true });
  lignes.sort((a, b) => a.t - b.t);
  $('f-table').replaceChildren(...lignes.map((l, i) => {
    const tr = document.createElement('tr');
    if (l.moi) tr.className = 'moi';
    for (const v of [i + 1, l.nom, l.fin || formatTemps(l.t)]) tr.insertCell().textContent = v;
    return tr;
  }));
  son.bip(place === 1 && !arrete ? 990 : 520, 0.9);
  majInterface();
}

/* =====================================================================
   7. INTERFACE
   ===================================================================== */
function majInterface() {
  const enCourse = etat === 'course' || etat === 'decompte';
  $('e-menu').hidden = etat !== 'menu';
  $('e-pause').hidden = etat !== 'pause';
  $('e-fin').hidden = etat !== 'fini';
  $('hud').hidden = !enCourse;
  $('b-pause').hidden = !enCourse;
  $('tactile').hidden = !(enCourse && modeTactile);
  document.body.classList.toggle('mode-combat', combat);
  if (!enCourse) $('h-armes').hidden = true;
  document.body.classList.toggle('mode-tactile', modeTactile);
  $('annonce').hidden = !enCourse;
  if (!enCourse) $('h-police').hidden = true;
  for (const b of document.querySelectorAll('[data-niveau]')) b.setAttribute('aria-pressed', b.dataset.niveau === niveau);
  const rec = parseFloat(lire(cleRecord()));
  $('h-record').textContent = rec ? formatTemps(rec) : '-';
  $('m-record').textContent = rec ? 'Ton record ici : ' + formatTemps(rec) : 'Pas encore de record ici';
}

/* Garage : change la voiture ou la couleur, et redessine l'aperçu */
function choisirVoiture(v, c) {
  choixVoiture = mod(v, VOITURES.length);
  choixCouleur = c;
  ecrire('course-voiture', choixVoiture);
  ecrire('course-couleur', choixCouleur);
  const m = VOITURES[choixVoiture];
  Rendu.choisir(choixVoiture, COULEURS[c][1]);
  $('g-nom').textContent = m.nom;
  $('g-texte').textContent = m.texte;
  ['g-vitesse', 'g-accel', 'g-tenue', 'g-pv'].forEach((id, i) => {
    const n = i < 3 ? m.notes[i] : COMBAT.pvVoitures[choixVoiture] / 28;
    $(id).style.width = n * 20 + '%';
    $(id).parentElement.setAttribute('aria-label', Math.round(n) + ' sur 5');
  });
  [...$('g-couleurs').children].forEach((b, i) => b.setAttribute('aria-pressed', i === c));
}

COULEURS.forEach(([nom, code], i) => {
  const b = document.createElement('button');
  b.style.background = code;
  b.title = nom;
  b.setAttribute('aria-label', nom);
  b.onclick = () => choisirVoiture(choixVoiture, i);
  $('g-couleurs').append(b);
});
$('g-avant').onclick = () => choisirVoiture(choixVoiture - 1, choixCouleur);
$('g-apres').onclick = () => choisirVoiture(choixVoiture + 1, choixCouleur);

function choisirCircuit(i) {
  choixCircuit = i;
  ecrire('course-circuit', i);
  chargerCircuit(i);
  Rendu.changerCircuit();
  nouvellePartie();
  [...$('c-circuits').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i));
  majInterface();
}

CIRCUITS.forEach((c, i) => {
  const b = document.createElement('button'), vue = document.createElement('i');
  vue.style.background = `linear-gradient(${c.ciel[0]}, ${c.ciel[1]} 55%, ${c.herbe[0]} 55%)`;
  b.append(vue, c.nom);
  b.onclick = () => choisirCircuit(i);
  $('c-circuits').append(b);
});

function choisirQualite(q) {
  ecrire('course-image', q);
  Rendu.reglerQualite(q);
  for (const b of document.querySelectorAll('[data-qualite]')) b.setAttribute('aria-pressed', Number(b.dataset.qualite) === q);
}
for (const b of document.querySelectorAll('[data-qualite]')) b.onclick = () => choisirQualite(Number(b.dataset.qualite));

/* Barre en haut : avancement de chaque voiture sur toute la course */
function dessinerProgression() {
  const c = $('h-progres'), g = c.getContext('2d'), l = c.width - 32, y = c.height / 2;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(255,255,255,.4)';
  g.fillRect(16, y - 2, l, 4);
  for (let t = 0; t <= NB_TOURS; t++) g.fillRect(15 + l * t / NB_TOURS, y - 9, 3, 18);
  const point = (v, couleur, r) => {
    g.fillStyle = couleur; g.beginPath();
    g.arc(16 + l * borne(v.d / (NB_TOURS * LONGUEUR), 0, 1), y, r, 0, 7); g.fill();
  };
  for (const v of rivaux) point(v, v.couleur, 7);
  point(joueur, '#fff', 13);
  point(joueur, COULEURS[choixCouleur][1], 10);
}

const reglerGroupe = (attribut, valeur) => {
  for (const b of document.querySelectorAll(`[data-${attribut}]`)) b.setAttribute('aria-pressed', b.dataset[attribut] === String(valeur));
};
function choisirMeteo(m) { meteo = m; ecrire('course-meteo', m); reglerGroupe('meteo', m); Rendu.changerCircuit(); }
function choisirTours(n) { NB_TOURS = n; ecrire('course-tours', n); reglerGroupe('tours', n); nouvellePartie(); majInterface(); }
for (const n of TOURS_POSSIBLES) {
  const b = document.createElement('button'); b.dataset.tours = n; b.textContent = n; b.setAttribute('aria-label', n + (n > 1 ? ' tours' : ' tour'));
  b.onclick = () => choisirTours(n); $('c-tours').append(b);
}
if (TOURS_POSSIBLES.includes(Number(lire('course-tours')))) NB_TOURS = Number(lire('course-tours'));
function choisirCombat(c) { combat = c; ecrire('course-combat', c ? '1' : '0'); reglerGroupe('combat', c ? 1 : 0); nouvellePartie(); majInterface(); }
for (const b of document.querySelectorAll('[data-combat]')) b.onclick = () => choisirCombat(b.dataset.combat === '1');
function choisirPolice(p) { avecPolice = p; ecrire('course-police', p ? '1' : '0'); reglerGroupe('police', p ? 1 : 0); nouvellePartie(); }
for (const b of document.querySelectorAll('[data-meteo]')) b.onclick = () => choisirMeteo(b.dataset.meteo);
for (const b of document.querySelectorAll('[data-police]')) b.onclick = () => choisirPolice(b.dataset.police === '1');

function majPoliceHud() {
  const actifs = policiers.filter(p => p.mode === 'poursuite');
  $('h-police').hidden = !actifs.length;
  if (!actifs.length) return;
  const m = Math.round(Math.min(...actifs.map(p => Math.abs(joueur.d - p.d))) / 326);
  $('h-police-texte').textContent = prise > 0.05 ? 'Accélère, ils te coincent !' : 'Police à ' + m + ' m';
  $('h-prise').style.transform = `scaleX(${prise})`;
}

function majHud() {
  majPoliceHud();
  dessinerProgression();
  $('h-place').textContent = classement();
  $('h-total').textContent = '/' + (rivaux.length + 1);
  $('h-tour').textContent = borne(Math.floor(joueur.d / LONGUEUR) + 1, 1, NB_TOURS) + '/' + NB_TOURS;
  $('h-temps').textContent = formatTemps(temps);
  $('h-vitesse').textContent = Math.round(joueur.v / VITESSE_MAX * KMH_MAX);
  const etatVoiture = combat ? joueur.pv / joueur.pvMax : 1 - usure(joueur);
  $('h-pv').textContent = combat ? Math.ceil(joueur.pv) + ' PV' : 'État de la voiture';
  $('h-armes').hidden = !combat;
  if (combat) for (const k of ['balles', 'missiles', 'huile', 'boucliers']) {
    const n = joueur.arm[k], e = $('a-' + k), actif = k === 'boucliers' && joueur.arm.bouclier > 0;
    const b = document.querySelector(`[data-stock="a-${k}"]`); b.textContent = n; b.parentElement.classList.toggle('vide', !n && !actif);      // boutons tactiles
    e.textContent = actif ? Math.ceil(joueur.arm.bouclier) + ' s' : n; e.parentElement.classList.toggle('vide', !n && !actif); e.parentElement.classList.toggle('en-cours', actif || (k === 'boucliers' && n > 0 && Combat.alerte > 0));
  }
  $('h-etat').style.transform = `scaleX(${etatVoiture})`;
  $('h-etat').style.background = etatVoiture > 0.6 ? '#5cc46a' : etatVoiture > 0.3 ? '#ffc233' : '#ff5a4d';
  $('h-nitro').style.transform = `scaleX(${joueur.nitro})`;
}

function relacher() { for (const t in touches) touches[t] = false; }

function lancer() {
  document.activeElement?.blur();
  son.demarrer();
  nouvellePartie();
  Rendu.vider();
  relacher();
  $('annonce').textContent = '';
  etat = 'decompte';
  majInterface();
}

let avantPause = 'course';
function pause(actif) {
  if (actif && (etat === 'course' || etat === 'decompte')) { avantPause = etat; etat = 'pause'; relacher(); }
  else if (!actif && etat === 'pause') { etat = avantPause; document.activeElement?.blur(); }
  majInterface();
}

function retourMenu() { nouvellePartie(); Rendu.vider(); etat = 'menu'; majInterface(); }

$('b-jouer').onclick = lancer;
$('b-rejouer').onclick = lancer;
$('b-reprendre').onclick = () => pause(false);
$('b-pause').onclick = () => pause(true);
$('b-quitter').onclick = retourMenu;
$('b-menu').onclick = retourMenu;
/* Écran des noms : le tien, puis les sept adversaires */
function appliquerNoms(noms) {
  NOMS_ORIGINE.forEach((origine, i) => {
    const n = String(noms?.[i] ?? '').trim().slice(0, LONGUEUR_NOM) || origine;
    if (i) ADVERSAIRES[i - 1].nom = n; else nomJoueur = n;
  });
}
function remplirNoms(noms) {
  $('n-liste').replaceChildren(...noms.map((n, i) => {
    const l = document.createElement('label'), p = document.createElement('i'), t = document.createElement('span'), c = document.createElement('input');
    p.style.background = i ? ADVERSAIRES[i - 1].couleur : COULEURS[choixCouleur][1];
    t.textContent = i ? 'Adversaire ' + i : 'Ton nom';
    c.maxLength = LONGUEUR_NOM; c.value = n; c.placeholder = NOMS_ORIGINE[i];
    l.append(p, t, c); return l;
  }));
}
$('b-noms').onclick = () => { remplirNoms([nomJoueur, ...ADVERSAIRES.map(a => a.nom)]); $('e-noms').hidden = false; $('n-liste').querySelector('input').select(); };
$('b-noms-annuler').onclick = () => { $('e-noms').hidden = true; };
$('b-noms-origine').onclick = () => remplirNoms(NOMS_ORIGINE);
$('f-noms').onsubmit = e => {
  e.preventDefault();
  const noms = [...$('n-liste').querySelectorAll('input')].map(c => c.value);
  appliquerNoms(noms); ecrire('course-noms', JSON.stringify(noms));
  nouvellePartie(); Rendu.renommer();
  $('e-noms').hidden = true;
};
$('b-credits').onclick = () => { $('e-credits').hidden = false; };
$('b-credits-fin').onclick = () => { $('e-credits').hidden = true; };
for (const b of document.querySelectorAll('[data-niveau]')) {
  b.onclick = () => { niveau = b.dataset.niveau; ecrire('course-niveau', niveau); majInterface(); };
}

/* e.code = position physique : KeyW/A/S/D correspond à ZQSD sur un clavier AZERTY */
const CLAVIER = {
  ArrowUp: 'gaz', KeyW: 'gaz', ArrowDown: 'frein', KeyS: 'frein',
  ArrowLeft: 'gauche', KeyA: 'gauche', ArrowRight: 'droite', KeyD: 'droite',
  Space: 'nitro',
  Digit1: 'tir', KeyJ: 'tir', Digit2: 'missile', KeyK: 'missile', Digit3: 'huile', KeyL: 'huile', Digit4: 'bouclier', KeyI: 'bouclier',
};
/* En combat, les flèches servent aux armes : on conduit avec ZQSD */
const FLECHES_ARMES = { ArrowUp: 'tir', ArrowLeft: 'missile', ArrowDown: 'huile', ArrowRight: 'bouclier' };
const toucheDe = code => (combat && etat !== 'menu' && FLECHES_ARMES[code]) || CLAVIER[code];
const UN_COUP = ['missile', 'huile', 'bouclier'];      // un seul usage par appui
addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) { if (e.key === 'Escape') $('e-noms').hidden = true; return; }      // on écrit un nom
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = toucheDe(e.code);
  if (t && (etat === 'course' || etat === 'decompte')) { if (!(e.repeat && UN_COUP.includes(t))) touches[t] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (etat === 'menu' && t === 'gauche') choisirVoiture(choixVoiture - 1, choixCouleur);
  if (etat === 'menu' && t === 'droite') choisirVoiture(choixVoiture + 1, choixCouleur);
  if (e.key.toLowerCase() === 'p' || e.key === 'Escape') pause(etat !== 'pause');
  if (e.key.toLowerCase() === 'm') son.basculer();
  if (e.key.toLowerCase() === 'f') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  }
});
addEventListener('keyup', e => { const t = toucheDe(e.code); if (t) touches[t] = false; });
addEventListener('blur', () => pause(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

for (const b of document.querySelectorAll('[data-touche]')) {
  const appuyer = v => e => { e.preventDefault(); touches[b.dataset.touche] = v; b.classList.toggle('actif', v); };
  b.addEventListener('pointerdown', e => { b.releasePointerCapture?.(e.pointerId); appuyer(true)(e); });
  b.addEventListener('pointerenter', e => { if (e.pointerType === 'touch' && e.buttons) appuyer(true)(e); });      // le doigt glisse d'un bouton à l'autre
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, appuyer(false));
  b.addEventListener('contextmenu', e => e.preventDefault());
}

/* =====================================================================
   8. BOUCLE PRINCIPALE
   ===================================================================== */
const PAS = 1 / 60;
let dernier = performance.now(), reserve = 0;

/* Décrit la situation au moteur sonore (son.js). Distances en mètres */
function decrireSon(enPiste) {
  const j = joueur, m = 1 / 326, r = j.v / VITESSE_MAX, courbe = enPiste ? Math.abs(segments[Math.floor(mod(j.d, LONGUEUR) / SEG) % NB_SEG].courbe) : 0;
  const voisin = o => ({ x: (o.x - j.x) * DEMI_ROUTE * m, z: (o.d - j.d) * m, v: o.v / VITESSE_MAX, gaz: o.frein || o.accident ? 0 : 0.85, voix: o.modele ?? 3 });
  const poursuivants = policiers.filter(p => p.mode === 'poursuite').map(voisin).sort((a, b) => Math.abs(a.z) - Math.abs(b.z));
  return {
    actif: enPiste, v: r, voix: choixVoiture, gaz: (touches.gaz || modeTactile) && !touches.frein && !j.accident ? 1 : 0, nitro: !!j.enNitro && etat === 'course',
    frein: j.frein && etat === 'course', vrille: !!j.accident, horsRoute: !!j.horsRoute, virage: r * r * courbe / 6 * VOITURES[choixVoiture].derive * 1.15,
    pluie: circuit.id === 'neige' ? 0 : { soleil: 0, pluie: 0.65, orage: 1 }[meteo], neige: circuit.id === 'neige',
    autres: [...rivaux, ...policiers].map(voisin).filter(o => Math.abs(o.z) < 70 && o.v > 0.005 || Math.abs(o.z) < 25).sort((a, b) => Math.abs(a.z) - Math.abs(b.z)).slice(0, 3),
    police: poursuivants[0] || null,
  };
}

function boucle(t) {
  const dt = Math.min(0.1, Math.max(0, (t - dernier) / 1000));
  reserve += dt;
  dernier = t;
  while (reserve >= PAS) { mettreAJour(PAS); reserve -= PAS; }
  Rendu.image(dt);
  if (etat === 'course' || etat === 'decompte') majHud();
  const enPiste = etat === 'course' || etat === 'decompte';
  if (son.vrai) son.vrai.maj(decrireSon(enPiste), dt || 0.016);
  let sirene = 0;
  if (etat === 'course') for (const p of policiers) if (p.mode === 'poursuite') sirene = Math.max(sirene, borne(1.1 - Math.abs(joueur.d - p.d) / 26000, 0.12, 1));
  if (!son.vrai) son.ambiance(sirene, !enPiste || circuit.id === 'neige' ? 0 : { soleil: 0, pluie: 0.7, orage: 1 }[meteo]);
  if (!son.vrai) son.moteur(joueur.v / VITESSE_MAX, etat === 'course' || etat === 'decompte');
  requestAnimationFrame(boucle);
}

/* Téléphone : plein écran et à l'horizontale dès qu'on démarre */
$('b-jouer').addEventListener('click', () => {
  if (!modeTactile || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
});
// Android peut vider la mémoire graphique quand le jeu est en arrière-plan : on repart proprement
$('jeu').addEventListener('webglcontextrestored', () => location.reload());

/* Laisse d'abord le menu s'afficher, puis prépare la 3D */
try { appliquerNoms(JSON.parse(lire('course-noms'))); } catch { appliquerNoms(null); }
$('b-jouer').disabled = true;
$('b-jouer').textContent = 'Chargement…';
nouvellePartie();
majInterface();
requestAnimationFrame(() => setTimeout(() => {
try {
  Rendu.initialiser($('jeu'));
  addEventListener('resize', Rendu.taille);
  choisirVoiture(choixVoiture, choixCouleur);
  choisirCircuit(choixCircuit);
  reglerGroupe('meteo', meteo);
  reglerGroupe('police', avecPolice ? 1 : 0);
  reglerGroupe('combat', combat ? 1 : 0);
  reglerGroupe('tours', NB_TOURS);
  choisirQualite(['0', '1', '2'].includes(lire('course-image')) ? Number(lire('course-image')) : modeTactile ? 1 : 2);      // téléphone : image moins lourde
  Rendu.preparer().catch(e => console.warn(e)).then(() => { dernier = performance.now(); requestAnimationFrame(t => { boucle(t); Rendu.pret(); }); });
} catch (e) {
  console.error(e);
  $('e-erreur').hidden = false;
  $('e-menu').hidden = true;
}
}, 30));
