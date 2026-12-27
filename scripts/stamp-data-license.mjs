// stamp-data-license.mjs — la mention et la licence dans les fichiers de données
// publiés (dist/*.geojson), demandées par l'ODbL d'OpenStreetMap (27/12/2026).
//
// Après `vite build` (npm postbuild), sur la copie en ligne seulement : les
// fichiers de public/ sont réécrits par l'app à chaque publication, et ne sont
// pas touchés.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const ODBL = 'https://opendatacommons.org/licenses/odbl/1-0/';
const OSM = '© les contributeurs d\'OpenStreetMap (https://www.openstreetmap.org/copyright)';

const PLACES = {
    attribution: `Noms, positions et types des lieux : en partie ${OSM}, sous licence ODbL 1.0.`,
    license: ODBL,
    rights: 'Descriptions et photos : © Stefan Martin, Heripia, tous droits réservés, sauf mention contraire. Elles ne font pas partie des données sous ODbL. https://heripia.com/conditions.html',
};
const ZONES = { attribution: `Limites des zones : ${OSM}, sous licence ODbL 1.0.`, license: ODBL };

/** Le même texte, avec la mention juste après le type. */
export function stamp(text, fileName) {
    const mention = JSON.stringify(/-zones\.geojson$/.test(fileName) ? ZONES : PLACES).slice(1, -1);
    const out = text.replace(/^\s*\{\s*"type"\s*:\s*"FeatureCollection"\s*,/, (head) => `${head}${mention},`);
    if (out === text) throw new Error(`${fileName} : début inattendu, mention de licence non posée.`);
    return out;
}

export function stampAll(distDir = DIST_DIR) {
    const files = readdirSync(distDir).filter((f) => f.endsWith('.geojson'));
    for (const f of files) {
        const out = stamp(readFileSync(join(distDir, f), 'utf8'), f);
        JSON.parse(out);
        writeFileSync(join(distDir, f), out, 'utf8');
    }
    console.log(`✓ licence des données : ${files.length} fichiers`);
    return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) stampAll();
