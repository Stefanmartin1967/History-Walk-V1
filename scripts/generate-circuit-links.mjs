// scripts/generate-circuit-links.mjs
// ============================================================
// LIENS COURTS DE CIRCUITS (décision de Stefan, 01/12/2026).
//
// Le lien de partage d'un circuit (`/?import=<ids>&name=…`) fait ~300
// caractères : Facebook l'affiche en clair, illisible (post Rym Beach du
// 29/11/2026 : 3 093 personnes, 16 clics sur le lien). Ce script génère,
// APRÈS le build Vite (hook npm `postbuild`, comme generate-poi-pages.mjs),
// une petite page par lien court : dist/c/<nom>/index.html.
//
// La page :
//  - porte titre, description et photo du circuit (balises og:) → Facebook
//    affiche une vignette au lieu de l'adresse brute ;
//  - renvoie aussitôt (JavaScript) vers l'app, avec `?map=` (la destination :
//    le lien long ne la donnait pas, un visiteur revenu de Charleroi ne
//    trouvait pas les étapes de Djerba) et le même `?import=` que le QR ;
//  - garde un bouton « Ouvrir le circuit » si le JavaScript ne part pas.
//
// Les noms courts sont choisis À LA MAIN (choix de Stefan) dans
// public/circuits/liens-courts.json, rattachés à l'ID du circuit : renommer
// le circuit ne casse pas le lien. Étapes et nom sont relus dans l'index
// publié (public/circuits/<map>.json) à chaque déploiement.
//
// Erreurs : un nom mal formé ou en double ARRÊTE le build (faute de saisie, à
// corriger). Un circuit introuvable (supprimé depuis) ou une destination non
// publiée ne l'arrête pas : avertissement, pas de page.
// ============================================================

import { ogImageSizeTags } from './jpeg-size.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { escapeHtml, PRELAUNCH, SITE_ORIGIN } from './generate-poi-pages.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = join(ROOT, 'public');
const DIST_DIR = join(ROOT, 'dist');
export const LINKS_FILE = 'circuits/liens-courts.json';

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ─── Helpers purs (testés dans tests/generate_circuit_links.test.js) ─────────

/** Valide la liste des liens courts. Lève une erreur lisible au 1er problème. */
export function validateLinks(links) {
    if (!Array.isArray(links)) throw new Error(`${LINKS_FILE} : « liens » doit être une liste.`);
    const seen = new Set();
    for (const l of links) {
        const nom = l?.nom;
        if (typeof nom !== 'string' || !NAME_RE.test(nom)) {
            throw new Error(`${LINKS_FILE} : nom « ${nom} » invalide (minuscules, chiffres et tirets seulement, ex. « rym-beach »).`);
        }
        if (seen.has(nom)) throw new Error(`${LINKS_FILE} : nom « ${nom} » utilisé deux fois.`);
        seen.add(nom);
        if (!l.destination || !l.circuit) {
            throw new Error(`${LINKS_FILE} : « ${nom} » doit indiquer « destination » et « circuit ».`);
        }
    }
    return links;
}

/** Adresse de l'app qui ouvre le circuit (même `import`/`name` que le QR). */
export function appUrl(mapId, circuit) {
    return `/?map=${encodeURIComponent(mapId)}&import=${(circuit.poiIds || []).join(',')}&name=${encodeURIComponent(circuit.name)}`;
}

/** « 7.4 km » (index) → « 7,4 km ». */
export function frenchDistance(distance) {
    return String(distance ?? '').trim().replace(/(\d)\.(\d)/, '$1,$2');
}

/** Description courte : celle du circuit si Stefan en a écrit une, sinon
 *  « Circuit à pied de 7,4 km, 7 étapes : A, B, … ». Une boucle répète son
 *  départ à la fin : il ne compte qu'une fois. */
export function circuitSummary(circuit, stepNames) {
    const own = String(circuit.description ?? '').replace(/\s+/g, ' ').trim();
    if (own) return own;
    const unique = [...new Set(stepNames.filter(Boolean))];
    const dist = frenchDistance(circuit.distance);
    const head = `Circuit à pied${dist ? ` de ${dist}` : ''}, ${unique.length} étape${unique.length > 1 ? 's' : ''}`;
    return unique.length ? `${head} : ${unique.join(', ')}.` : `${head}.`;
}

const PAGE_CSS = `
:root{--brand:#0D3B66;--bg:#F0F4F8;--ink:#102A43;--ink-soft:#587088}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.6}
header{background:var(--brand);padding:14px 20px}header a{color:#fff;text-decoration:none;font-weight:700;font-size:1.15rem;letter-spacing:.02em}
main{max-width:720px;margin:0 auto;padding:28px 20px 48px}
.eyebrow{color:var(--ink-soft);font-size:.85rem;text-transform:uppercase;letter-spacing:.06em;margin:0 0 6px}
h1{margin:0;font-size:1.6rem;line-height:1.25}
.photo{width:100%;border-radius:12px;margin:20px 0 4px;display:block}
.cta{display:block;text-align:center;background:var(--brand);color:#fff;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:12px;margin-top:24px}
footer{text-align:center;color:var(--ink-soft);font-size:.85rem;padding:24px 20px}
`.trim();

export function renderCircuitLinkPage({ nom, mapId, mapName, circuit, steps, prelaunch = PRELAUNCH, photoExists = () => true, imageSizeTags = () => '' }) {
    const pageUrl = `${SITE_ORIGIN}/c/${nom}/`;
    const target = appUrl(mapId, circuit);
    const summary = circuitSummary(circuit, steps.map(s => s?.properties?.['Nom du site FR']));
    // 1re photo d'une étape, dans l'ordre de marche.
    let photo = null;
    for (const s of steps) {
        photo = (s?.properties?.photos || []).find(ph => /^https:\/\//i.test(ph) || photoExists(ph));
        if (photo) break;
    }
    const isFull = photo && /^https:\/\//i.test(photo);
    const imageUrl = photo ? (isFull ? photo : `${SITE_ORIGIN}/${photo}`) : `${SITE_ORIGIN}/og-image.png`;
    const photoSrc = photo && (isFull ? photo : `/${photo}`);

    return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
${prelaunch ? '  <meta name="robots" content="noindex, nofollow">\n' : ''}  <title>${escapeHtml(circuit.name)} — ${escapeHtml(mapName)} | Heripia</title>
  <meta name="description" content="${escapeHtml(summary)}">
  <link rel="icon" href="/favicon.ico">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Heripia">
  <meta property="og:locale" content="fr_FR">
  <meta property="og:title" content="${escapeHtml(circuit.name)} — ${escapeHtml(mapName)}">
  <meta property="og:description" content="${escapeHtml(summary)}">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
${imageSizeTags(photo)}  <meta property="og:url" content="${escapeHtml(pageUrl)}">
  <script>location.replace(${JSON.stringify(target).replace(/</g, '\\u003c')});</script>
  <style>${PAGE_CSS}</style>
</head>
<body>
  <header><a href="/">Heripia</a></header>
  <main>
    <p class="eyebrow">Circuit — ${escapeHtml(mapName)}</p>
    <h1>${escapeHtml(circuit.name)}</h1>
${photo ? `    <img class="photo" src="${escapeHtml(photoSrc)}" alt="${escapeHtml(circuit.name)}">\n` : ''}    <p>${escapeHtml(summary)}</p>
    <a class="cta" href="${escapeHtml(target)}">Ouvrir le circuit dans Heripia</a>
  </main>
  <footer>© Heripia — découverte du patrimoine à pied</footer>
</body>
</html>
`;
}

// ─── Génération ──────────────────────────────────────────────────────────────

export function generate({ publicDir = PUBLIC_DIR, distDir = DIST_DIR, prelaunch = PRELAUNCH } = {}) {
    if (!existsSync(distDir)) {
        throw new Error(`dist/ introuvable (${distDir}) — lancer après \`vite build\`.`);
    }
    const linksPath = join(publicDir, LINKS_FILE);
    if (!existsSync(linksPath)) {
        console.log(`ℹ ${LINKS_FILE} absent : aucun lien court.`);
        return 0;
    }
    const links = validateLinks(JSON.parse(readFileSync(linksPath, 'utf8')).liens);
    const destinations = JSON.parse(readFileSync(join(publicDir, 'destinations.json'), 'utf8'));
    const photoExists = (rel) => existsSync(join(publicDir, rel));
    const cache = new Map();
    let count = 0;

    for (const { nom, destination: mapId, circuit: circuitId } of links) {
        const dest = destinations.maps?.[mapId];
        if (!dest || dest.status !== 'published') {
            console.warn(`⚠ /c/${nom} : destination « ${mapId} » absente ou non publiée, pas de page.`);
            continue;
        }
        if (!cache.has(mapId)) {
            const index = JSON.parse(readFileSync(join(publicDir, 'circuits', `${mapId}.json`), 'utf8'));
            const geojson = JSON.parse(readFileSync(join(publicDir, dest.file), 'utf8'));
            const byId = new Map((geojson.features || []).map(f => [f.properties?.HW_ID, f]));
            cache.set(mapId, { index, byId });
        }
        const { index, byId } = cache.get(mapId);
        const circuit = (Array.isArray(index) ? index : []).find(c => c.id === circuitId);
        if (!circuit) {
            console.warn(`⚠ /c/${nom} : circuit ${circuitId} introuvable dans circuits/${mapId}.json (supprimé ?), pas de page.`);
            continue;
        }
        const steps = (circuit.poiIds || []).map(id => byId.get(id)).filter(Boolean);
        const dir = join(distDir, 'c', nom);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), renderCircuitLinkPage({
            nom, mapId, mapName: dest.name, circuit, steps, prelaunch, photoExists,
            imageSizeTags: (photo) => ogImageSizeTags(photo, publicDir),
        }), 'utf8');
        count++;
        console.log(`✓ /c/${nom} → ${circuit.name}`);
    }
    console.log(`✓ ${count} lien(s) court(s) de circuit`);
    return count;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    generate();
}
