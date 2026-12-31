'use strict';

/* =====================================================================
   1. RÉGLAGES : modifie ces valeurs pour changer le comportement du jeu
   ===================================================================== */
const NB_TOURS = 3;
const VITESSE_MAX = 12000;        // unités par seconde
const KMH_MAX = 240;              // vitesse affichée à VITESSE_MAX
const ACCELERATION = VITESSE_MAX / 5;
const FREINAGE = VITESSE_MAX / 1.6;
const DECELERATION = VITESSE_MAX / 6;
const FORCE_CENTRIFUGE = 0.28;    // plus haut = virages plus difficiles
const NITRO_BONUS = 1.22;

const NIVEAUX = {                 // vitesse des adversaires (min, max)
  facile:    [0.74, 0.86],
  normal:    [0.82, 0.94],
  difficile: [0.90, 0.99],
};

const ADVERSAIRES = [
  { nom: 'Léa',    couleur: '#2f7de1' },
  { nom: 'Hugo',   couleur: '#f2b01e' },
  { nom: 'Mia',    couleur: '#26a269' },
  { nom: 'Tiana',  couleur: '#f4f4f0' },
  { nom: 'Rado',   couleur: '#8a4fd0' },
  { nom: 'Sofia',  couleur: '#ef7a29' },
  { nom: 'Karim',  couleur: '#2b2f38' },
];

/* Voitures du joueur. 1 = valeur normale.
   vmax : vitesse de pointe     accel : accélération
   derive : glisse en virage (plus bas = tient mieux la route)
   herbe : ralentissement hors route (plus bas = mieux)
   notes : barres affichées dans le garage, sur 5 (vitesse, accélération, tenue de route) */
const VOITURES = [
  { nom: 'Comète', texte: 'Équilibrée, idéale pour débuter',
    vmax: 1,    accel: 1,    derive: 0.9,    herbe: 1,    notes: [4, 3, 3],
    forme: { toit: 22, retrait: 28, caisse: 78, aileron: 54 } },
  { nom: 'Flèche', texte: 'La plus rapide, mais lente à relancer après une erreur',
    vmax: 1.04, accel: 0.85, derive: 0.94, herbe: 1.1,  notes: [5, 2, 2],
    forme: { toit: 36, retrait: 40, caisse: 86, aileron: 30 } },
  { nom: 'Puma', texte: 'Petite et nerveuse, elle repart très vite',
    vmax: 0.95, accel: 1.4,  derive: 0.95, herbe: 1,    notes: [3, 5, 2],
    forme: { toit: 10, retrait: 16, caisse: 78 } },
  { nom: 'Titan', texte: "Le 4x4 : il s'accroche et craint peu l'herbe",
    vmax: 0.94, accel: 1,    derive: 0.75, herbe: 0.35, notes: [2, 3, 5],
    forme: { toit: 6, retrait: 8, caisse: 64, barres: true } },
];
const COULEURS = [
  ['Rouge', '#e0342b'], ['Bleu', '#1f5fd0'], ['Jaune', '#f5c518'],
  ['Vert', '#1f9d63'], ['Blanc', '#f1f2ef'], ['Noir', '#30343d'],
];

/* Géométrie de la route */
const SEG = 200;                  // longueur d'un segment
const DEMI_ROUTE = 2000;
const HAUTEUR_CAMERA = 1000;
const PROFONDEUR = 0.84;
const RECUL = 1100;               // distance entre la caméra et la voiture
const NB_VISIBLES = 260;          // nombre de segments dessinés
const LARGEUR_VOITURE = 620;
const LONGUEUR_VOITURE = 360;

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
    ciel: ['#3f86c6', '#dcebf0'], monts: ['#9db9cc', '#7fa79a'], brume: '201,220,217',
    herbe: ['#5f9e4c', '#569344'], route: ['#5d626b', '#585d66'], bord: ['#f1f1ec', '#cc3229'],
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
    ciel: ['#d9773f', '#fbe3b5'], monts: ['#cf9468', '#b5734a'], brume: '243,217,173',
    herbe: ['#dcb472', '#d5aa66'], route: ['#6d6660', '#68615b'], bord: ['#f4ecd8', '#b8452c'],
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
    ciel: ['#7fa8cb', '#eef4f8'], monts: ['#b9cad9', '#93abc0'], brume: '232,239,244',
    herbe: ['#f3f6f9', '#e5ecf2'], route: ['#626a75', '#5d6570'], bord: ['#d3352b', '#2a5fa8'],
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
    ciel: ['#070d1f', '#4a3568'], monts: ['#241f45', '#171a36'], brume: '52,42,84', etoiles: true,
    herbe: ['#22313a', '#1e2c34'], route: ['#434852', '#3f444e'], bord: ['#e8e4da', '#e0a01e'],
    decors: [['immeuble1', 1300, 1900, 0.5], ['immeuble2', 1300, 1900, 0.5]], lampadaires: true,
    trace: [
      [40, 60, 40,  0,   0], [30, 40, 30,  5,   0], [20, 40, 20,  0,   0], [30, 40, 30,  5, 300],
      [30, 40, 30, -5, 300], [30, 70, 30,  0, 900], [40, 60, 40, -4,   0], [25, 25, 25,  4,   0],
      [25, 25, 25, -4,   0], [25, 25, 25,  4,   0], [30, 90, 30,  0,   0], [40, 60, 40, -6, 200],
      [30, 40, 30,  3, 500], [30, 50, 30,  6, 100], [40, 90, 40,  0,   0],
    ],
  },
];
let circuit = CIRCUITS[0];

/* Largeur "solide" de chaque décor ; absent = on passe au travers */
const SOLIDE = {
  flecheD: 0.45, flecheG: 0.45, sapin: 0.12, arbre: 0.12, sapinNeige: 0.12, cactus: 0.18,
  rocher: 0.42, rocherNeige: 0.42, immeuble1: 0.48, immeuble2: 0.48, lampeG: 0.04, lampeD: 0.04,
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
    } else if (n % 4 === 0) {
      const cote = hasard() < 0.5 ? -1 : 1;
      let tirage = hasard(), k = 0;
      while (k < circuit.decors.length - 1 && tirage >= circuit.decors[k][3]) tirage -= circuit.decors[k++][3];
      const [type, min, max] = circuit.decors[k];
      s.decors.push({ type, x: cote * (1.72 + hasard() * 3.4), l: min + hasard() * (max - min) });
    }
    if (circuit.lampadaires && n % 24 === 6) {
      s.decors.push({ type: 'lampeG', x: -1.25, l: 1100 }, { type: 'lampeD', x: 1.25, l: 1100 });
    }
  }
  segments[0].decors.push({ type: 'portique', x: 0, l: 5000 });
}

function altitude(z) {
  const p = mod(z, LONGUEUR) / SEG;
  const i = Math.floor(p) % NB_SEG;
  return melange(segments[i].y1, segments[i].y2, p - Math.floor(p));
}

/* =====================================================================
   4. IMAGES (dessinées une seule fois, par le code)
   ===================================================================== */
function creerImage(l, h, dessin) {
  const c = document.createElement('canvas');
  c.width = l; c.height = h;
  dessin(c.getContext('2d'));
  return c;
}

function polygone(g, couleur, ...p) {
  g.fillStyle = couleur;
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.closePath();
  g.fill();
}

function rectArrondi(g, couleur, x, y, l, h, r) {
  g.fillStyle = couleur;
  g.beginPath();
  g.roundRect(x, y, l, h, r);
  g.fill();
}

/* Voiture vue de derrière. inclinaison : -1 gauche, 0 droit, 1 droite */
const FORME_SPORT = VOITURES[0].forme;

function imageVoiture(couleur, inclinaison, frein, forme = FORME_SPORT) {
  return creerImage(320, 200, g => {
    const d = inclinaison * 14;
    const { toit, retrait, caisse, aileron, barres } = forme;
    const bas = caisse + 6, gt = 70 + retrait, dt = 250 - retrait;   // bas du toit, coins gauche et droit
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath(); g.ellipse(160, 186, 150, 12, 0, 0, 7); g.fill();
    // roues
    rectArrondi(g, '#17191d', 22, 126, 52, 62, 10);
    rectArrondi(g, '#17191d', 246, 126, 52, 62, 10);
    // toit et vitre
    polygone(g, couleur, 70, bas, gt + d, toit, dt + d, toit, 250, bas);
    polygone(g, 'rgba(0,0,0,.18)', 70, bas, gt + d, toit, dt + d, toit, 250, bas);
    polygone(g, '#1d2a38', 84, bas - 2, gt + 8 + d, toit + 10, dt - 8 + d, toit + 10, 236, bas - 2);
    polygone(g, 'rgba(255,255,255,.22)', 110, bas - 2, 128 + d, toit + 10, 156 + d, toit + 10, 142, bas - 2);
    if (barres) {
      rectArrondi(g, '#22262d', gt + d + 6, toit - 6, 10, 10, 2);
      rectArrondi(g, '#22262d', dt + d - 16, toit - 6, 10, 10, 2);
      rectArrondi(g, '#22262d', gt + d, toit - 6, dt - gt, 5, 2);
    }
    // carrosserie
    rectArrondi(g, couleur, 18, caisse, 284, 156 - caisse, 18);
    rectArrondi(g, 'rgba(255,255,255,.22)', 30, caisse + 4, 260, 9, 4);
    rectArrondi(g, 'rgba(0,0,0,.25)', 18, 134, 284, 22, 10);
    // aileron
    if (aileron !== undefined) {
      rectArrondi(g, '#22262d', 62, aileron + 8, 12, caisse - aileron - 4, 2);
      rectArrondi(g, '#22262d', 246, aileron + 8, 12, caisse - aileron - 4, 2);
      rectArrondi(g, couleur, 34, aileron, 252, 13, 5);
      rectArrondi(g, 'rgba(0,0,0,.28)', 34, aileron + 7, 252, 6, 3);
    }
    // feux
    const feu = frein ? '#ff3b30' : '#8e1b16';
    rectArrondi(g, feu, 32, 98, 60, 22, 6);
    rectArrondi(g, feu, 228, 98, 60, 22, 6);
    if (frein) {
      rectArrondi(g, '#ffb3ad', 44, 104, 36, 9, 4);
      rectArrondi(g, '#ffb3ad', 240, 104, 36, 9, 4);
    }
    // plaque et bas de caisse
    rectArrondi(g, '#f2f2ec', 126, 102, 68, 20, 3);
    rectArrondi(g, '#22262d', 70, 148, 180, 22, 6);
    rectArrondi(g, '#9aa1ab', 92, 156, 26, 11, 5);
    rectArrondi(g, '#9aa1ab', 202, 156, 26, 11, 5);
  });
}

function jeuVoiture(couleur, forme) {
  const img = {};
  for (const i of [-1, 0, 1]) img[i] = [imageVoiture(couleur, i, false, forme), imageVoiture(couleur, i, true, forme)];
  return img;
}

function imageFleche(sens) {
  return creerImage(200, 190, g => {
    g.fillStyle = '#6d737b'; g.fillRect(40, 90, 12, 100); g.fillRect(148, 90, 12, 100);
    rectArrondi(g, '#f4f4f0', 0, 0, 200, 110, 8);
    rectArrondi(g, '#c92a22', 8, 8, 184, 94, 5);
    g.translate(100, 55); g.scale(sens, 1);
    for (const x of [-50, 15]) polygone(g, '#fff', x, -34, x + 20, -34, x + 46, 0, x + 20, 34, x, 34, x + 26, 0);
  });
}

function imageSapin(clair, fonce, neige) {
  return creerImage(200, 300, g => {
    g.fillStyle = '#5b4030'; g.fillRect(88, 240, 24, 60);
    for (const [y, l] of [[90, 100], [40, 78], [0, 54]]) {
      polygone(g, fonce, 100, y, 100 + l, y + 165, 100 - l, y + 165);
      polygone(g, clair, 100, y, 100, y + 165, 100 - l, y + 165);
      if (neige) polygone(g, '#fff', 100, y, 100 + l * 0.5, y + 82, 100 + l * 0.2, y + 70, 100, y + 90, 100 - l * 0.25, y + 70, 100 - l * 0.5, y + 82);
    }
  });
}

function imageRocher(clair, fonce, neige) {
  return creerImage(240, 150, g => {
    polygone(g, fonce, 0, 150, 26, 70, 90, 12, 160, 24, 216, 80, 240, 150);
    polygone(g, clair, 0, 150, 26, 70, 90, 12, 112, 66, 84, 150);
    if (neige) polygone(g, '#fff', 40, 58, 90, 12, 160, 24, 196, 60, 150, 48, 112, 62, 80, 44);
  });
}

function imageImmeuble(mur, cote, seuil) {
  return creerImage(240, 520, g => {
    g.fillStyle = mur; g.fillRect(0, 20, 240, 500);
    g.fillStyle = cote; g.fillRect(190, 20, 50, 500); g.fillRect(40, 0, 60, 20);
    for (let y = 0; y < 13; y++) for (let x = 0; x < 5; x++) {
      const allumee = (x * 7 + y * 13 + x * y * 5) % 10 < seuil;
      g.fillStyle = allumee ? '#ffd982' : 'rgba(0,0,0,.35)';
      g.fillRect(16 + x * 34, 42 + y * 36, 20, 20);
    }
  });
}

function imageLampe(sens) {                  // sens : 1 = bras vers la droite
  return creerImage(300, 420, g => {
    g.translate(150, 0); g.scale(sens, 1);
    g.fillStyle = '#7d8694'; g.fillRect(-5, 30, 10, 390); g.fillRect(-5, 30, 100, 8);
    const halo = g.createRadialGradient(92, 46, 4, 92, 46, 46);
    halo.addColorStop(0, 'rgba(255,226,150,.9)'); halo.addColorStop(1, 'rgba(255,226,150,0)');
    g.fillStyle = halo; g.fillRect(44, 0, 100, 94);
    g.fillStyle = '#fff3cf'; g.fillRect(72, 38, 40, 9);
  });
}

const images = {
  joueur: null,                   // créée par choisirVoiture()
  sapin: imageSapin('#2f7a50', '#24603f'),
  sapinNeige: imageSapin('#3a6f63', '#2c574f', true),
  rocher: imageRocher('#c58a5c', '#9c6440'),
  rocherNeige: imageRocher('#8f9aa8', '#717d8c', true),
  immeuble1: imageImmeuble('#36406a', '#2a3256', 5),
  immeuble2: imageImmeuble('#4b3a63', '#3a2c50', 4),
  lampeG: imageLampe(1),
  lampeD: imageLampe(-1),
  cactus: creerImage(160, 260, g => {
    rectArrondi(g, '#3f7d4a', 62, 0, 36, 262, 18);
    rectArrondi(g, '#3f7d4a', 10, 60, 28, 90, 14); rectArrondi(g, '#3f7d4a', 10, 122, 70, 28, 14);
    rectArrondi(g, '#3f7d4a', 122, 36, 28, 90, 14); rectArrondi(g, '#3f7d4a', 82, 98, 68, 28, 14);
    rectArrondi(g, '#5a9a62', 70, 8, 8, 246, 4);
  }),
  arbre: creerImage(240, 300, g => {
    g.fillStyle = '#6a4a35'; g.fillRect(106, 180, 28, 120);
    for (const [x, y, r, c] of [[80, 140, 70, '#3c7d36'], [160, 140, 70, '#35702f'], [120, 85, 80, '#4a9341'], [100, 70, 44, '#5da552']]) {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }),
  buisson: creerImage(200, 100, g => {
    for (const [x, y, r, c] of [[50, 66, 40, '#35702f'], [148, 66, 40, '#35702f'], [100, 50, 50, '#4a9341']]) {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    g.clearRect(0, 98, 200, 2);
  }),
  flecheD: imageFleche(1),
  flecheG: imageFleche(-1),
  portique: creerImage(1000, 340, g => {
    g.fillStyle = '#d5d9de'; g.fillRect(10, 30, 24, 310); g.fillRect(966, 30, 24, 310);
    g.fillStyle = '#16263a'; g.fillRect(0, 0, 1000, 92);
    for (let x = 0; x < 20; x++) for (let y = 0; y < 4; y++) {
      g.fillStyle = (x + y) % 2 ? '#fff' : '#16181c';
      g.fillRect(x < 10 ? x * 23 : 540 + x * 23, y * 23, 23, 23);
    }
    g.fillStyle = '#fff'; g.font = '900 64px "Segoe UI", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ARRIVÉE', 500, 49);
  }),
};
for (const a of ADVERSAIRES) a.images = jeuVoiture(a.couleur);

/* =====================================================================
   5. SON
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
  bip(freq, duree) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.35, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duree);
    o.connect(g).connect(this.sortie);
    o.start(); o.stop(c.currentTime + duree);
  },
  choc() {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.bruit;
    s.connect(this.sortie); s.start();
  },
  basculer() {
    this.muet = !this.muet;
    ecrire('course-muet', this.muet ? '1' : '0');
    if (this.ctx) this.sortie.gain.value = this.muet ? 0 : 0.5;
  },
};

/* =====================================================================
   6. ÉTAT DE LA PARTIE
   ===================================================================== */
let etat = 'menu';                // menu, decompte, course, pause, fini
let niveau = NIVEAUX[lire('course-niveau')] ? lire('course-niveau') : 'normal';
const indice = (cle, liste) => liste[lire(cle)] ? Number(lire(cle)) : 0;
let choixVoiture = indice('course-voiture', VOITURES);
let choixCouleur = indice('course-couleur', COULEURS);
let choixCircuit = indice('course-circuit', CIRCUITS);
let joueur, rivaux, temps, decompte, tourAffiche, finAnnonce, secousse, decalageFond = 0;
let modeTactile = matchMedia('(pointer: coarse)').matches;
const touches = { gauche: false, droite: false, gaz: false, frein: false, nitro: false };

/* "d" = distance totale parcourue ; la ligne de départ est à d = 0 */
function nouvellePartie() {
  const grille = i => ({ d: -500 - i * 420, x: i % 2 ? 0.4 : -0.4 });
  const [min, max] = NIVEAUX[niveau];
  rivaux = ADVERSAIRES.map((a, i) => ({
    ...a, ...grille(i),
    v: 0, cibleX: i % 2 ? 0.4 : -0.4, minuterie: 2 + Math.random() * 3,
    allure: melange(max, min, i / (ADVERSAIRES.length - 1)),
    fin: null, penche: 0,
  }));
  joueur = { ...grille(ADVERSAIRES.length), v: 0, nitro: 1, enNitro: false, penche: 0, frein: false, fin: null };
  temps = 0; decompte = 3.99; tourAffiche = 1; finAnnonce = 0; secousse = 0;
}

/* Un record par circuit et par difficulté (Collines garde les anciens records) */
function cleRecord() {
  return 'course-record-' + (choixCircuit ? circuit.id + '-' : '') + niveau;
}

function classement() {
  return 1 + rivaux.filter(r => r.fin !== null ? (joueur.fin === null || r.fin < joueur.fin) : r.d > joueur.d).length;
}

/* =====================================================================
   7. MISE À JOUR (60 fois par seconde)
   ===================================================================== */
function annoncer(texte, duree = 1.5) { $('annonce').textContent = texte; finAnnonce = duree; }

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
  if (etat === 'course') {
    collisions();
    const tour = Math.floor(joueur.d / LONGUEUR) + 1;
    if (joueur.d >= NB_TOURS * LONGUEUR) terminer();
    else if (tour > tourAffiche) {
      tourAffiche = tour;
      annoncer(tour === NB_TOURS ? 'Dernier tour' : 'Tour ' + tour);
      son.bip(660, 0.4);
    }
  }
}

function deplacerJoueur(dt) {
  const j = joueur, modele = VOITURES[choixVoiture];
  const auto = etat === 'fini';   // après l'arrivée, la voiture ralentit seule
  const gaz = !auto && (touches.gaz || modeTactile) && !touches.frein;
  const frein = auto || touches.frein;
  const dir = auto ? 0 : (touches.droite ? 1 : 0) - (touches.gauche ? 1 : 0);
  const ratio = j.v / VITESSE_MAX;
  const courbe = segments[Math.floor(mod(j.d, LONGUEUR) / SEG) % NB_SEG].courbe;

  // nitro : il faut 10 % de réserve pour la déclencher
  j.enNitro = gaz && touches.nitro && j.nitro > (j.enNitro ? 0 : 0.1);
  j.nitro = borne(j.nitro + (j.enNitro ? -0.35 : 0.06) * dt, 0, 1);

  const vmax = VITESSE_MAX * modele.vmax * (j.enNitro ? NITRO_BONUS : 1);
  if (frein) j.v -= (auto ? DECELERATION : FREINAGE) * dt;
  else if (gaz && j.v <= vmax) j.v = Math.min(vmax, j.v + ACCELERATION * modele.accel * (j.enNitro ? 2 : 1) * dt);
  else j.v -= DECELERATION * dt;

  // hors de la route : l'herbe freine
  const horsRoute = Math.abs(j.x) > 1.02;
  if (horsRoute && j.v > VITESSE_MAX * 0.3) j.v -= VITESSE_MAX * 0.75 * modele.herbe * dt;
  j.v = Math.max(0, j.v);

  if (auto) j.x = approche(j.x, 0, dt * 0.5 * ratio);
  else {
    j.x += dir * 2 * Math.min(1, ratio * 1.5) * dt;
    j.x -= 2 * ratio * ratio * courbe * FORCE_CENTRIFUGE * modele.derive * dt;
  }
  j.x = borne(j.x, -2.4, 2.4);
  j.penche = dir;
  j.frein = frein;
  j.horsRoute = horsRoute;
  const avant = j.d;
  j.d += j.v * dt;
  decalageFond += courbe * ratio * dt * 0.05;

  // choc contre le décor
  if (Math.abs(j.x) > 1.1 && j.v > VITESSE_MAX * 0.15) {
    for (let s = Math.floor(avant / SEG) + 1; s <= Math.floor(j.d / SEG); s++) {
      for (const o of segments[mod(s, NB_SEG)].decors) {
        if (!SOLIDE[o.type]) continue;
        const demi = o.l * SOLIDE[o.type] + LARGEUR_VOITURE * 0.45;
        if (Math.abs(o.x - j.x) * DEMI_ROUTE < demi) {
          j.v *= 0.15; secousse = 1; son.choc();
          j.x += o.x > j.x ? -0.25 : 0.25;
          return;
        }
      }
    }
  }
}

function deplacerRivaux(dt) {
  const tous = etat === 'fini' ? rivaux : [...rivaux, joueur];
  for (const r of rivaux) {
    const courbe = segments[Math.floor(mod(r.d, LONGUEUR) / SEG) % NB_SEG].courbe;
    let cible = VITESSE_MAX * r.allure * (1 - Math.abs(courbe) * 0.008);
    // léger équilibrage pour garder la course serrée
    const ecart = r.d - joueur.d;
    if (ecart > 9000) cible *= 0.95; else if (ecart < -9000) cible *= 1.04;
    if (r.fin !== null) cible *= 0.6;

    if ((r.minuterie -= dt) <= 0) {
      r.cibleX = Math.random() * 1.3 - 0.65;
      r.minuterie = 3 + Math.random() * 4;
    }
    for (const a of tous) {
      if (a === r) continue;
      const dz = a.d - r.d, dx = a.x - r.x;
      if (dz > 0 && dz < 1800 && Math.abs(dx) < 0.36 && a.v < cible) {
        r.cibleX = a.x > 0 ? a.x - 0.5 : a.x + 0.5;      // dépasse par le côté libre
        r.minuterie = Math.max(r.minuterie, 1);
        if (dz < 600) cible = Math.min(cible, a.v * 0.97);
      }
    }
    const avantX = r.x;
    r.x = approche(r.x, borne(r.cibleX, -0.8, 0.8), 0.7 * (r.v / VITESSE_MAX) * dt);
    r.penche = Math.sign(Math.round((r.x - avantX) / dt * 4));
    r.frein = cible < r.v * 0.93;
    r.v = approche(r.v, cible, (r.frein ? FREINAGE : ACCELERATION * 0.95) * dt);
    r.d += r.v * dt;
    if (r.fin === null && r.d >= NB_TOURS * LONGUEUR) r.fin = temps;
  }
}

function collisions() {
  const j = joueur, demi = LARGEUR_VOITURE / DEMI_ROUTE * 0.92;
  for (const r of rivaux) {
    const dz = r.d - j.d, dx = r.x - j.x;
    if (Math.abs(dz) >= LONGUEUR_VOITURE || Math.abs(dx) >= demi) continue;
    const cote = dx >= 0 ? 1 : -1;
    if (Math.abs(dx) > demi * 0.7) {                    // contact par le côté
      j.x -= cote * 0.03; r.x += cote * 0.03; r.cibleX = r.x;
    } else if (dz > 0 && j.v > r.v) {                   // le joueur percute
      if (j.v - r.v > VITESSE_MAX * 0.05) { secousse = 0.7; son.choc(); }
      j.v = r.v * 0.8; r.v *= 1.03;
      j.d = r.d - LONGUEUR_VOITURE;
    } else if (dz <= 0 && r.v > j.v) {                  // le joueur est percuté
      r.v = j.v * 0.8;
      r.d = j.d - LONGUEUR_VOITURE;
    }
  }
}

function terminer() {
  joueur.fin = temps;
  etat = 'fini';
  annoncer('');
  const place = classement();
  const cle = cleRecord();
  const ancien = parseFloat(lire(cle));
  const record = !(ancien <= temps);
  if (record) ecrire(cle, String(temps));

  $('f-titre').textContent = place === 1 ? 'Victoire !' : place + 'e place';
  $('f-texte').textContent = 'Ton temps : ' + formatTemps(temps) +
    (record ? ' (nouveau record)' : ' · Record : ' + formatTemps(ancien));

  // temps estimé pour les voitures encore en course
  const lignes = rivaux.map(r => ({
    nom: r.nom,
    t: r.fin ?? temps + (NB_TOURS * LONGUEUR - r.d) / (VITESSE_MAX * r.allure),
  }));
  lignes.push({ nom: 'Toi', t: temps, moi: true });
  lignes.sort((a, b) => a.t - b.t);
  $('f-table').replaceChildren(...lignes.map((l, i) => {
    const tr = document.createElement('tr');
    if (l.moi) tr.className = 'moi';
    for (const v of [i + 1, l.nom, formatTemps(l.t)]) tr.insertCell().textContent = v;
    return tr;
  }));
  son.bip(place === 1 ? 990 : 520, 0.9);
  majInterface();
}

/* =====================================================================
   8. DESSIN
   ===================================================================== */
const toile = $('jeu');
const g = toile.getContext('2d');
let L = 0, H = 0, echelleX = 0;

function redimensionner() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  L = toile.width = Math.max(1, Math.round(innerWidth * dpr));
  H = toile.height = Math.max(1, Math.round(innerHeight * dpr));
  echelleX = borne(H * 0.89, L / 2 * 0.8, L / 2 * 1.5);
}
addEventListener('resize', redimensionner);

function dessinerFond() {
  const horizon = H / 2;
  const ciel = g.createLinearGradient(0, 0, 0, horizon);
  ciel.addColorStop(0, circuit.ciel[0]); ciel.addColorStop(1, circuit.ciel[1]);
  g.fillStyle = ciel; g.fillRect(0, 0, L, horizon + 1);
  g.fillStyle = `rgb(${circuit.brume})`; g.fillRect(0, horizon, L, H - horizon);
  if (circuit.etoiles) {
    g.fillStyle = 'rgba(255,255,255,.7)';
    for (let i = 0; i < 70; i++) {
      const t = H * (i % 7 ? 0.002 : 0.004);
      g.fillRect(mod(i * 0.618 - decalageFond * 0.3, 1) * L, (i * 0.377 % 1) * horizon * 0.7, t, t);
    }
  }
  for (const [couleur, haut, freq, vit] of [[circuit.monts[0], 0.17, 5, 0.6], [circuit.monts[1], 0.09, 9, 1]]) {
    g.fillStyle = couleur;
    g.beginPath(); g.moveTo(0, horizon + 2);
    for (let i = 0; i <= 80; i++) {
      const u = i / 80 * (L / H) * 0.6 + decalageFond * vit;
      const h = 0.5 + 0.28 * Math.sin(u * freq) + 0.15 * Math.sin(u * freq * 2.3 + 1) + 0.07 * Math.sin(u * freq * 5.1);
      g.lineTo(i / 80 * L, horizon - h * haut * H);
    }
    g.lineTo(L, horizon + 2); g.fill();
  }
}

function bande(couleur, a, b, x1, x2) {     // x1, x2 : -1 = bord gauche, 1 = bord droit
  polygone(g, couleur, a.x + a.l * x1, a.y, a.x + a.l * x2, a.y, b.x + b.l * x2, b.y, b.x + b.l * x1, b.y);
}

function dessinerImage(img, x, y, l, coupe) {
  const h = l * img.height / img.width;
  if (l < 1 || x + l / 2 < 0 || x - l / 2 > L || y - h >= coupe) return;
  const visible = Math.min(1, (coupe - (y - h)) / h);
  g.drawImage(img, 0, 0, img.width, img.height * visible, x - l / 2, y - h, l, h * visible);
}

function dessiner() {
  g.setTransform(1, 0, 0, 1, 0, 0);
  dessinerFond();
  if (secousse > 0) g.translate((Math.random() - 0.5) * secousse * H * 0.03, (Math.random() - 0.5) * secousse * H * 0.03);

  const camera = joueur.d - RECUL;
  const camZ = mod(camera, LONGUEUR);
  const base = Math.floor(camZ / SEG) % NB_SEG;
  const reste = camZ - base * SEG;
  const camY = altitude(joueur.d) + HAUTEUR_CAMERA;
  const camX = joueur.x * DEMI_ROUTE;

  const projeter = (x, y, z) => {
    const e = PROFONDEUR / Math.max(z, 1);
    return { x: L / 2 + e * (x - camX) * echelleX, y: Math.round(H / 2 - e * (y - camY) * H / 2), l: e * DEMI_ROUTE * echelleX, z };
  };

  // --- route, de près vers loin
  const vus = [];
  let x = 0, dx = -segments[base].courbe * (reste / SEG), plafond = H;
  for (let n = 0; n < NB_VISIBLES; n++) {
    const i = (base + n) % NB_SEG, s = segments[i];
    const a = projeter(x, s.y1, n * SEG - reste);
    const b = projeter(x + dx, s.y2, (n + 1) * SEG - reste);
    x += dx; dx += s.courbe;
    vus.push({ a, b, s, coupe: plafond });
    if (a.z <= PROFONDEUR * 100 || b.y >= a.y || b.y >= plafond) continue;

    const clair = Math.floor(i / 3) % 2 === 0;
    g.fillStyle = circuit.herbe[clair ? 0 : 1];
    g.fillRect(-20, b.y, L + 40, a.y - b.y);
    bande(circuit.bord[clair ? 0 : 1], a, b, -1.1, 1.1);
    bande(circuit.route[clair ? 0 : 1], a, b, -1, 1);
    if (i < 3) {
      for (let k = 0; k < 16; k++) bande((k + i) % 2 ? '#fff' : '#16181c', a, b, -1 + k / 8, -1 + (k + 1) / 8);
    } else if (clair) {
      bande('#eceae0', a, b, -0.345, -0.32);
      bande('#eceae0', a, b, 0.32, 0.345);
    }
    const brume = 1 - Math.exp(-((n / NB_VISIBLES) ** 2) * 3);
    if (brume > 0.03) {
      g.fillStyle = `rgba(${circuit.brume},${brume.toFixed(3)})`;
      g.fillRect(-20, b.y, L + 40, a.y - b.y);
    }
    plafond = b.y;
  }

  // --- voitures adverses rangées par segment
  const parSegment = new Map();
  for (const r of rivaux) {
    const rel = mod(r.d - camera, LONGUEUR);
    const n = Math.floor((rel + reste) / SEG);
    if (rel < 350 || n >= NB_VISIBLES) continue;
    if (!parSegment.has(n)) parSegment.set(n, []);
    parSegment.get(n).push({ r, t: (rel + reste) / SEG - n, rel });
  }

  // --- décor et voitures, de loin vers près
  const nJoueur = Math.floor((RECUL + reste) / SEG);
  for (let n = NB_VISIBLES - 1; n >= 1; n--) {
    const { a, b, s, coupe } = vus[n];
    if (a.z > 250) {
      const voile = 1 - n / NB_VISIBLES;
      g.globalAlpha = Math.min(1, voile * 4);
      for (const o of s.decors) dessinerImage(images[o.type], a.x + a.l * o.x, a.y, a.l * o.l / DEMI_ROUTE, coupe);
      g.globalAlpha = 1;
    }
    const liste = parSegment.get(n) || [];
    liste.sort((p, q) => q.rel - p.rel);
    let fait = n !== nJoueur;
    for (const { r, t, rel } of liste) {
      if (!fait && rel < RECUL) { dessinerJoueur(); fait = true; }
      const l = PROFONDEUR / rel * DEMI_ROUTE * echelleX;
      const q = a.z > 0 ? (l - a.l) / (b.l - a.l || 1) : t;  // interpolation en perspective
      dessinerImage(r.images[r.penche][r.frein ? 1 : 0], melange(a.x, b.x, q) + l * r.x, melange(a.y, b.y, q), l * LARGEUR_VOITURE / DEMI_ROUTE, coupe);
    }
    if (!fait) dessinerJoueur();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (etat === 'course' || etat === 'decompte') dessinerProgression();
}

function dessinerJoueur() {
  const e = PROFONDEUR / RECUL;
  const l = e * LARGEUR_VOITURE * echelleX;
  const ratio = joueur.v / VITESSE_MAX;
  const vibre = (Math.random() - 0.5) * ratio * (joueur.horsRoute ? 0.012 : 0.003) * H;
  const y = H / 2 + e * HAUTEUR_CAMERA * H / 2 + vibre;
  if (joueur.enNitro) {
    for (const c of [-0.17, 0.17]) {
      const f = l * (0.10 + Math.random() * 0.08);
      polygone(g, '#ff9d2e', L / 2 + l * (c - 0.045), y - l * 0.09, L / 2 + l * (c + 0.045), y - l * 0.09, L / 2 + l * c, y - l * 0.09 + f);
    }
  }
  dessinerImage(images.joueur[joueur.penche][joueur.frein && etat !== 'decompte' ? 1 : 0], L / 2, y, l, H * 2);
  if (joueur.horsRoute && ratio > 0.1) {
    g.fillStyle = 'rgba(122,98,62,.55)';
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.arc(L / 2 + (Math.random() - 0.5) * l * 1.1, y - Math.random() * l * 0.15, l * (0.02 + Math.random() * 0.05), 0, 7);
      g.fill();
    }
  }
}

/* Barre en haut : avancement de chaque voiture sur toute la course */
function dessinerProgression() {
  const l = Math.min(L * 0.36, H * 0.7), x0 = (L - l) / 2, y = Math.max(H * 0.125, 82 * L / innerWidth), r = H * 0.009;
  rectArrondi(g, 'rgba(16,28,44,.72)', x0 - r * 2, y - r * 1.8, l + r * 4, r * 3.6, r * 1.8);
  g.fillStyle = 'rgba(255,255,255,.45)';
  for (let t = 1; t < NB_TOURS; t++) g.fillRect(x0 + l * t / NB_TOURS - 1, y - r, 2, r * 2);
  const point = (v, couleur, taille) => {
    g.fillStyle = couleur; g.beginPath();
    g.arc(x0 + l * borne(v.d / (NB_TOURS * LONGUEUR), 0, 1), y, taille, 0, 7); g.fill();
  };
  for (const v of rivaux) point(v, v.couleur, r);
  point(joueur, '#fff', r * 1.6);
  point(joueur, COULEURS[choixCouleur][1], r * 1.2);
}

/* =====================================================================
   9. INTERFACE
   ===================================================================== */
function majInterface() {
  const enCourse = etat === 'course' || etat === 'decompte';
  $('e-menu').hidden = etat !== 'menu';
  $('e-pause').hidden = etat !== 'pause';
  $('e-fin').hidden = etat !== 'fini';
  $('hud').hidden = !enCourse;
  $('b-pause').hidden = !enCourse;
  $('tactile').hidden = !(enCourse && modeTactile);
  document.body.classList.toggle('mode-tactile', modeTactile);
  $('annonce').hidden = !enCourse;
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
  images.joueur = jeuVoiture(COULEURS[c][1], m.forme);
  const apercu = $('g-apercu').getContext('2d');
  apercu.clearRect(0, 0, 320, 200);
  apercu.drawImage(images.joueur[0][0], 0, 0);
  $('g-nom').textContent = m.nom;
  $('g-texte').textContent = m.texte;
  ['g-vitesse', 'g-accel', 'g-tenue'].forEach((id, i) => {
    $(id).style.width = m.notes[i] * 20 + '%';
    $(id).parentElement.setAttribute('aria-label', m.notes[i] + ' sur 5');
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

function majHud() {
  $('h-place').textContent = classement();
  $('h-total').textContent = '/' + (rivaux.length + 1);
  $('h-tour').textContent = borne(Math.floor(joueur.d / LONGUEUR) + 1, 1, NB_TOURS) + '/' + NB_TOURS;
  $('h-temps').textContent = formatTemps(temps);
  $('h-vitesse').textContent = Math.round(joueur.v / VITESSE_MAX * KMH_MAX);
  $('h-nitro').style.transform = `scaleX(${joueur.nitro})`;
}

function relacher() { for (const t in touches) touches[t] = false; }

function lancer() {
  document.activeElement?.blur();
  son.demarrer();
  nouvellePartie();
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

function retourMenu() { nouvellePartie(); etat = 'menu'; majInterface(); }

$('b-jouer').onclick = lancer;
$('b-rejouer').onclick = lancer;
$('b-reprendre').onclick = () => pause(false);
$('b-pause').onclick = () => pause(true);
$('b-quitter').onclick = retourMenu;
$('b-menu').onclick = retourMenu;
for (const b of document.querySelectorAll('[data-niveau]')) {
  b.onclick = () => { niveau = b.dataset.niveau; ecrire('course-niveau', niveau); majInterface(); };
}

/* e.code = position physique : KeyW/A/S/D correspond à ZQSD sur un clavier AZERTY */
const CLAVIER = {
  ArrowUp: 'gaz', KeyW: 'gaz', ArrowDown: 'frein', KeyS: 'frein',
  ArrowLeft: 'gauche', KeyA: 'gauche', ArrowRight: 'droite', KeyD: 'droite',
  Space: 'nitro',
};
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = CLAVIER[e.code];
  if (t && (etat === 'course' || etat === 'decompte')) { touches[t] = true; e.preventDefault(); }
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
addEventListener('keyup', e => { if (CLAVIER[e.code]) touches[CLAVIER[e.code]] = false; });
addEventListener('blur', () => pause(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

for (const b of document.querySelectorAll('[data-touche]')) {
  const appuyer = v => e => { e.preventDefault(); touches[b.dataset.touche] = v; b.classList.toggle('actif', v); };
  b.addEventListener('pointerdown', appuyer(true));
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, appuyer(false));
  b.addEventListener('contextmenu', e => e.preventDefault());
}

/* =====================================================================
   10. BOUCLE PRINCIPALE
   ===================================================================== */
const PAS = 1 / 60;
let dernier = performance.now(), reserve = 0;

function boucle(t) {
  reserve += Math.min(0.1, Math.max(0, (t - dernier) / 1000));
  dernier = t;
  while (reserve >= PAS) { mettreAJour(PAS); reserve -= PAS; }
  dessiner();
  if (etat === 'course' || etat === 'decompte') majHud();
  son.moteur(joueur.v / VITESSE_MAX, etat === 'course' || etat === 'decompte');
  requestAnimationFrame(boucle);
}

redimensionner();
choisirVoiture(choixVoiture, choixCouleur);
choisirCircuit(choixCircuit);
requestAnimationFrame(boucle);
