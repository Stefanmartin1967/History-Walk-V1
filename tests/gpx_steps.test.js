import { describe, it, expect, afterEach } from 'vitest';
import { state } from '../src/state.js';
import {
    gpxStepsOf, parseGpxSteps, stepsFingerprint, describeStepChanges,
    withDe, autoCircuitBaseName, isAutoCircuitName, isLooseAutoCircuitName, rememberPublishedSteps, publishedStepsFingerprint,
} from '../src/gpx-steps.js';
import { escapeXml } from '../src/utils.js';

// Étapes (<wpt>) d'un GPX de circuit (17/11/2026) : une fiche renommée, déplacée
// ou complétée laissait les GPX de ses circuits périmés (12 sur 24 à Djerba).

const poi = (id, lon, lat, props = {}, userData) => ({
    properties: { HW_ID: id, 'Nom du site FR': `Lieu ${id}`, ...props, ...(userData ? { userData } : {}) },
    geometry: { coordinates: [lon, lat] },
});

// Écrit les <wpt> comme generateGPXString (gpx.js).
const toWpts = (steps) => steps.map(s => `
    <wpt lat="${s.lat}" lon="${s.lon}">
      <name>${escapeXml(s.name)}</name>
      <desc>${escapeXml(s.desc)}</desc>${s.link ? `
      <link href="${escapeXml(s.link)}">
        <text>Lien vers le site</text>
      </link>` : ''}
    </wpt>`).join('');

describe('gpxStepsOf', () => {
    it('reprend nom, description, lien Source et position, overlay prioritaire', () => {
        const [s] = gpxStepsOf([poi('A', 10.85, 33.87,
            { description: 'ancien', descriptionPublic: true, Source: 'https://a.example' },
            { 'Nom du site FR': 'Mosquée Takwa (Bardaoui)', description: 'neuf' })]);
        expect(s).toEqual({ name: 'Mosquée Takwa (Bardaoui)', desc: 'neuf', link: 'https://a.example', lat: 33.87, lon: 10.85 });
    });

    it("n'écrit un lien que pour une adresse web", () => {
        expect(gpxStepsOf([poi('A', 1, 2, { Source: 'Livre de Derriks, p. 12' })])[0].link).toBe('');
    });
});

describe('la description dans le GPX (29/12/2026)', () => {
    const desc = (props, ud) => gpxStepsOf([poi('A', 1, 2, props, ud)])[0].desc;
    afterEach(() => { state.isAdmin = false; state.customFeatures = []; });

    it("l'admin publie les GPX : jamais un brouillon, même d'un lieu créé ici", () => {
        state.isAdmin = true;
        state.customFeatures = [poi('A', 1, 2)];
        expect(desc({ description: 'Brouillon' })).toBe('');
        expect(desc({ description: 'Texte', descriptionPublic: true })).toBe('Texte');
        expect(desc({ description: 'Texte' }, { descriptionPublic: true })).toBe('Texte');
        expect(desc({ description: 'Texte', descriptionPublic: true }, { descriptionPublic: false })).toBe('');
    });

    it('un utilisateur emporte ce qu’il lit : le publié et ses propres textes', () => {
        expect(desc({ description: 'Brouillon' })).toBe('');
        expect(desc({ description: 'Brouillon' }, { description: 'Le mien' })).toBe('Le mien');
    });

    it("l'ancienne Info GPX n'est plus lue, le gras perd ses astérisques", () => {
        expect(desc({ info_gpx: 'Court' })).toBe('');
        expect(desc({ description: 'Une **tour**\nronde', descriptionPublic: true })).toBe('Une tour\nronde');
    });
});

describe('parseGpxSteps + stepsFingerprint', () => {
    const features = [
        poi('A', 10.851234567, 33.871234567, { descriptionPublic: true, description: 'Coupole & minaret « blanc »', Source: 'https://x.example/?a=1&b=2' }),
        poi('B', 10.9, 33.8, { 'Nom du site FR': "Mosquée d'Ouled Hlel" }),
    ];

    it('relit exactement les étapes écrites : même empreinte', () => {
        const steps = gpxStepsOf(features);
        const parsed = parseGpxSteps(`<gpx>${toWpts(steps)}<trk></trk></gpx>`);
        expect(parsed).toHaveLength(2);
        expect(parsed[0].name).toBe('Lieu A');
        expect(parsed[0].desc).toBe('Coupole & minaret « blanc »');
        expect(parsed[0].link).toBe('https://x.example/?a=1&b=2');
        expect(parsed[1].name).toBe("Mosquée d'Ouled Hlel");
        expect(stepsFingerprint(parsed)).toBe(stepsFingerprint(steps));
    });

    it('voit un renommage, un déplacement, un texte ou un lien changé', () => {
        const fp = stepsFingerprint(gpxStepsOf(features));
        const variants = [
            [poi('A', 10.851234567, 33.871234567, { 'Nom du site FR': 'Autre', descriptionPublic: true, description: 'Coupole & minaret « blanc »', Source: 'https://x.example/?a=1&b=2' }), features[1]],
            [poi('A', 10.8513, 33.871234567, { descriptionPublic: true, description: 'Coupole & minaret « blanc »', Source: 'https://x.example/?a=1&b=2' }), features[1]],
            [poi('A', 10.851234567, 33.871234567, { descriptionPublic: true, description: 'Autre texte', Source: 'https://x.example/?a=1&b=2' }), features[1]],
            [poi('A', 10.851234567, 33.871234567, { descriptionPublic: true, description: 'Coupole & minaret « blanc »' }), features[1]],
        ];
        variants.forEach(v => expect(stepsFingerprint(gpxStepsOf(v))).not.toBe(fp));
    });

    it('ignore les espaces de bord et un écart de position sous le micro-degré', () => {
        const a = [{ name: 'X', desc: 'd', link: '', lat: 33.1234561, lon: 10.1 }];
        const b = [{ name: ' X ', desc: 'd\n', link: '', lat: 33.1234564, lon: 10.1 }];
        expect(stepsFingerprint(a)).toBe(stepsFingerprint(b));
    });

    it('aucune étape : pas d’empreinte', () => {
        expect(stepsFingerprint([])).toBeNull();
        expect(parseGpxSteps('<gpx><trk/></gpx>')).toEqual([]);
    });
});

describe('describeStepChanges', () => {
    const s = (name, extra = {}) => ({ name, desc: '', link: '', lat: 1, lon: 2, ...extra });

    it('détaille les renommages et compte le reste', () => {
        const d = describeStepChanges(
            [s('Mosquée Taqwa'), s('B'), s('C'), s('Mosquée Taqwa')],
            [s('Mosquée Takwa (Bardaoui)'), s('B', { lat: 1.5 }), s('C'), s('Mosquée Takwa (Bardaoui)')]);
        expect(d.renamed).toEqual([{ from: 'Mosquée Taqwa', to: 'Mosquée Takwa (Bardaoui)' }]);
        expect(d.others).toBe(1);
        expect(d.countChanged).toBe(false);
    });

    it('signale un nombre d’étapes différent (GPX publié décalé)', () => {
        expect(describeStepChanges([s('A'), s('B'), s('C')], [s('A'), s('B')]).countChanged).toBe(true);
    });
});

describe('nom automatique', () => {
    it('base : extrémités, ou boucle', () => {
        expect(autoCircuitBaseName('B', 'A', false)).toBe('Circuit de B à A');
    });

    it('élision devant une voyelle ou un h muet (24/12/2026)', () => {
        expect(withDe('Arbre de la Liberté (Mellet)')).toBe("d'Arbre de la Liberté (Mellet)");
        expect(withDe('Église Saint-Pierre')).toBe("d'Église Saint-Pierre");
        expect(withDe('Huilerie souterraine')).toBe("d'Huilerie souterraine");
        expect(withDe('Hôtel de Ville')).toBe("d'Hôtel de Ville");
        expect(withDe('Houch (Khazroun)')).toBe('de Houch (Khazroun)');
        expect(withDe('Mosquée Fadhloun')).toBe('de Mosquée Fadhloun');
    });

    it('un nom publié avant l\'élision reste un nom automatique', () => {
        const e = 'Église Notre-Dame';
        expect(isAutoCircuitName(`Boucle autour de ${e}`, e, e, true)).toBe(true);
        expect(isAutoCircuitName(`Boucle autour d'${e}`, e, e, true)).toBe(true);
        expect(isLooseAutoCircuitName('Boucle autour de église notre dame', e, e, true)).toBe(true);
    });

    it('boucle', () => {
        expect(autoCircuitBaseName('B', 'B', true)).toBe('Boucle autour de B');
    });

    it('reconnaît le nom automatique, y compris rendu unique', () => {
        expect(isAutoCircuitName('Circuit de Mosquée Kharoubi à Mosquée Turkiya', 'Mosquée Kharoubi', 'Mosquée Turkiya', false)).toBe(true);
        expect(isAutoCircuitName('Boucle autour de Rym Beach via Mosquée X', 'Rym Beach', 'Rym Beach', true)).toBe(true);
        expect(isAutoCircuitName('Boucle autour de Rym Beach (2)', 'Rym Beach', 'Rym Beach', true)).toBe(true);
    });

    it('ne prend jamais un nom tapé à la main pour un nom automatique', () => {
        expect(isAutoCircuitName('Les mosquées du sud', 'A', 'B', false)).toBe(false);
        expect(isAutoCircuitName('Circuit de A à B et retour', 'A', 'B', false)).toBe(false);
        expect(isAutoCircuitName('Circuit de A à C', 'A', 'B', false)).toBe(false);
    });

    // 19/12/2026 : « belle motte » → « Belle-Motte ».
    it('comparaison souple : casse, accents, traits d’union et espaces ignorés', () => {
        const loose = (n) => isLooseAutoCircuitName(n, 'Cimetière français de Belle-Motte', 'Cimetière français de Belle-Motte', true);
        expect(loose('Boucle autour de Cimetière français de belle motte')).toBe(true);
        expect(loose('Boucle autour de cimetiere francais de  Belle - Motte')).toBe(true);
        expect(loose('Boucle autour de Cimetière français de belle motte (2)')).toBe(true);
        expect(loose('Boucle autour de Cimetière français de belle motte via Chapelle')).toBe(true);
        expect(isLooseAutoCircuitName("Circuit de Chapelle d'Ongnies à B", 'Chapelle d’Ongnies', 'B', false)).toBe(true);
    });

    it('comparaison souple : un nom tapé à la main reste un nom tapé à la main', () => {
        const loose = (n) => isLooseAutoCircuitName(n, 'Cimetière français de Belle-Motte', 'Cimetière français de Belle-Motte', true);
        expect(loose('Autour du cimetière français')).toBe(false);
        expect(loose('Boucle autour de Cimetière français de belle motte et retour')).toBe(false);
        expect(loose('Boucle autour de Cimetière de Belle-Motte')).toBe(false);
    });
});

describe('empreintes publiées pendant la session', () => {
    it('retient ce qu’on vient de publier', () => {
        const steps = [{ name: 'X', desc: '', link: '', lat: 1, lon: 2 }];
        rememberPublishedSteps('gs-1', steps);
        expect(publishedStepsFingerprint('gs-1')).toBe(stepsFingerprint(steps));
        expect(publishedStepsFingerprint('gs-inconnu')).toBeNull();
    });
});
