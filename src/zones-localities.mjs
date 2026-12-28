// src/zones-localities.mjs
// Localités et communes (Stefan, 28/12/2026) : Trazegnies n'est plus une commune
// depuis les fusions, mais c'est le nom que tout le monde dit. Les zones d'une
// destination à territoire (la Wallonie) sont donc les anciennes communes d'OSM
// (niveau 9), chacune avec sa commune d'aujourd'hui (`commune`). Une commune sans
// ancienne commune connue reste une zone entière, sans `commune`.
// Sans dépendance (.mjs) : aussi lu par les scripts Node.

const GRID = 14;         // points d'essai par côté, pour trouver la commune d'une localité
const DECIMALS = 5;      // 1 m : bien assez pour ranger un lieu, et un quart de poids en moins
const UNCOVERED = 0.02;  // part d'une commune sans localité, au-delà de laquelle elle reste dessous

const outerRings = (g) => (g?.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [g?.coordinates?.[0]]).filter(Boolean);

function inRing([x, y], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

// Une zone prête à être interrogée : ses anneaux et leur cadre.
function shape(feature) {
    const rings = outerRings(feature.geometry);
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    rings.forEach((r) => r.forEach(([x, y]) => {
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }));
    const has = (p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3] && rings.some((r) => inRing(p, r));
    const points = [];
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
        const p = [box[0] + (box[2] - box[0]) * (i + 0.5) / GRID, box[1] + (box[3] - box[1]) * (j + 0.5) / GRID];
        if (has(p)) points.push(p);
    }
    return { feature, has, points };
}

const roundTo = (c) => (typeof c === 'number' ? Number(c.toFixed(DECIMALS)) : c.map(roundTo));
const light = (f) => ({ ...f, geometry: { ...f.geometry, coordinates: roundTo(f.geometry.coordinates) } });

/**
 * Les zones d'un territoire : ses localités, et les communes qui n'en ont pas.
 * Deux localités du même nom portent leur commune : « Saint-Denis (Mons) » ; celle
 * qui a donné son nom à la sienne le garde seul (Perwez, et « Perwez (Ohey) »).
 * @param {Array} communes features OSM de niveau 8
 * @param {Array} localities features OSM de niveau 9
 * @returns {Array} features ({ name, osm_id, admin_level, commune?, parent_osm_id? })
 */
export function composeLocalities(communes, localities) {
    const parents = communes.map((f) => ({ ...shape(f), children: [] }));
    localities.map(shape).forEach((loc) => {
        // La commune qui tient le plus de ses points : une limite partagée ne trompe pas.
        let best = null, most = loc.points.length / 2;
        parents.forEach((p) => {
            const n = loc.points.filter(p.has).length;
            if (n > most) { most = n; best = p; }
        });
        best?.children.push(loc);
    });
    const zones = [];
    const under = []; // en dernier : la première zone qui contient le lieu l'emporte
    parents.forEach(({ feature, points, children }) => {
        if (children.length < 2) { zones.push(feature); return; }
        const { name, osm_id } = feature.properties;
        children.forEach(({ feature: f }) => zones.push({
            ...f,
            properties: {
                ...f.properties,
                name: f.properties.name.replace(/, partie de .*| \(section\)$/, ''), // précisions d'OSM (Heinsch, Brugelette)
                commune: name,
                parent_osm_id: osm_id,
            },
        }));
        const bare = points.filter((p) => !children.some((c) => c.has(p))).length;
        if (bare > points.length * UNCOVERED) under.push({ ...feature, properties: { ...feature.properties, commune: name } });
    });
    const communesOf = {};
    zones.forEach(({ properties: { name, commune = name } }) => { (communesOf[name] ||= new Set()).add(commune); });
    return [...zones.map((f) => {
        const { name, commune } = f.properties;
        return communesOf[name].size > 1 && commune && commune !== name ? { ...f, properties: { ...f.properties, name: `${name} (${commune})` } } : f;
    }), ...under].map(light);
}
