/* Fabrique l'application Android : node android/construire.js [numéro de version]
   Outils attendus dans D:\Projets\outils-android (ou variable OUTILS_ANDROID). */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const ICI = __dirname, JEU = path.dirname(ICI), OUTILS = process.env.OUTILS_ANDROID || 'D:/Projets/outils-android';
const BT = OUTILS + '/sdk/build-tools/android-15', JAR = OUTILS + '/sdk/platforms/android-35/android.jar', JAVA = OUTILS + '/jdk/bin/';
const T = path.join(ICI, 'construction'), version = Number(process.argv[2]) || 1;
const lancer = (f, ...a) => execFileSync(f, a, { stdio: ['ignore', 'inherit', 'inherit'] });
const liste = (d, ext) => fs.readdirSync(d, { recursive: true }).filter(f => f.endsWith(ext)).map(f => path.join(d, f));

fs.rmSync(T, { recursive: true, force: true });
for (const d of ['assets/ressources', 'classes', 'dex']) fs.mkdirSync(path.join(T, d), { recursive: true });
for (const f of ['index.html', 'style.css', 'icone.ico', 'three.min.js', 'chargeurs.js', 'rendu3d.js', 'son.js', 'combat.js', 'game.js']) fs.copyFileSync(path.join(JEU, f), path.join(T, 'assets', f));
for (const f of fs.readdirSync(path.join(JEU, 'ressources'))) if (f.endsWith('.js')) fs.copyFileSync(path.join(JEU, 'ressources', f), path.join(T, 'assets/ressources', f));
// icône : l'image PNG contenue dans icone.ico
const ico = fs.readFileSync(path.join(JEU, 'icone.ico')); fs.writeFileSync(path.join(ICI, 'res/drawable-nodpi/voiture.png'), ico.subarray(ico.readUInt32LE(18), ico.readUInt32LE(18) + ico.readUInt32LE(14)));

lancer(BT + '/aapt2.exe', 'compile', '--dir', path.join(ICI, 'res'), '-o', path.join(T, 'res.zip'));
lancer(BT + '/aapt2.exe', 'link', '-I', JAR, '--manifest', path.join(ICI, 'AndroidManifest.xml'), '--min-sdk-version', '26', '--target-sdk-version', '35',
  '--version-code', String(version), '--version-name', '1.' + version, '-o', path.join(T, 'brut.apk'), path.join(T, 'res.zip'));
lancer(JAVA + 'javac.exe', '-encoding', 'UTF-8', '--release', '11', '-Xlint:-options', '-cp', JAR, '-d', path.join(T, 'classes'), ...liste(path.join(ICI, 'src'), '.java'));
lancer(JAVA + 'java.exe', '-cp', BT + '/lib/d8.jar', 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', JAR, '--output', path.join(T, 'dex'), ...liste(path.join(T, 'classes'), '.class'));
// les fichiers du jeu passent par jar : sous Windows, aapt2 écrit « ressources\\x.js », introuvable sur Android
lancer(JAVA + 'jar.exe', '-uf', path.join(T, 'brut.apk'), '-C', path.join(T, 'dex'), 'classes.dex', '-C', T, 'assets');
lancer(BT + '/zipalign.exe', '-f', '4', path.join(T, 'brut.apk'), path.join(T, 'aligne.apk'));

// clé de signature : la même doit resservir pour chaque mise à jour
const cle = path.join(ICI, 'cle'), magasin = path.join(cle, 'rallye.p12'), secret = path.join(cle, 'mot-de-passe.txt');
if (!fs.existsSync(magasin)) {
  fs.mkdirSync(cle, { recursive: true }); fs.writeFileSync(secret, crypto.randomBytes(18).toString('hex'));
  lancer(JAVA + 'keytool.exe', '-genkeypair', '-keystore', magasin, '-storetype', 'PKCS12', '-storepass:file', secret, '-alias', 'rallye', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10950', '-dname', 'CN=Ny mpanao rallye');
}
const apk = path.join(JEU, 'Ny-mpanao-rallye.apk');
lancer(JAVA + 'java.exe', '-jar', BT + '/lib/apksigner.jar', 'sign', '--ks', magasin, '--ks-pass', 'file:' + secret, '--out', apk, path.join(T, 'aligne.apk'));
lancer(JAVA + 'java.exe', '-jar', BT + '/lib/apksigner.jar', 'verify', apk);
fs.rmSync(apk + '.idsig', { force: true });
console.log('Prêt :', apk, (fs.statSync(apk).size / 1e6).toFixed(1) + ' Mo');
fs.rmSync(T, { recursive: true, force: true });
