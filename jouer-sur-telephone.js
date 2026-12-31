/* Prête le jeu au téléphone par le Wi-Fi. Seuls les fichiers du jeu sont accessibles. */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const PORT = Number(process.env.PORT) || 8080;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ico': 'image/x-icon' };
const PERMIS = /^(index\.html|style\.css|icone\.ico|(three\.min|chargeurs|rendu3d|son|combat|game)\.js|ressources\/[a-z-]+\.js)$/;

http.createServer((req, res) => {
  const nom = req.url.split('?')[0].slice(1) || 'index.html';
  if (!PERMIS.test(nom)) { res.writeHead(404); res.end(); return; }
  const chemin = path.join(__dirname, nom);
  fs.stat(chemin, (err, infos) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const marque = `"${infos.size}-${Math.round(infos.mtimeMs)}"`, entetes = { 'Content-Type': TYPES[path.extname(nom)], 'Cache-Control': 'no-cache', ETag: marque };
    if (req.headers['if-none-match'] === marque) { res.writeHead(304, entetes); res.end(); return; }
    res.writeHead(200, { ...entetes, 'Content-Length': infos.size });
    fs.createReadStream(chemin).pipe(res);
  });
}).on('error', e => console.log(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà pris : la fenêtre est peut-être déjà ouverte.` : e.message)).listen(PORT, () => {
  const adresses = Object.entries(os.networkInterfaces()).filter(([nom]) => !/nord|vpn|tun|vethernet|virtual/i.test(nom)).flatMap(([nom, l]) => l.filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => `http://${a.address}:${PORT}   (${nom})`));
  console.log('\n  Sur le téléphone, connecté au même Wi-Fi, ouvre Chrome et tape :\n\n    ' + (adresses.join('\n    ') || 'aucun réseau trouvé') + '\n\n  Laisse cette fenêtre ouverte pendant que tu joues. Ferme-la pour arrêter.\n');
});
