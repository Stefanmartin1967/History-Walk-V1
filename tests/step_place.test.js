// step_place.test.js
// Où l'appli range un lieu ajouté à un circuit (step-place.js).

import { describe, it, expect } from 'vitest';
import { bestPlace } from '../src/step-place.js';

// Sur une ligne est-ouest, en mètres (à l'équateur : 111 320 m par degré).
const at = (x, y = 0) => ({ geometry: { coordinates: [x / 111320, y / 111320] } });
const steps = [at(0), at(1000), at(2000)];

describe('bestPlace', () => {
    it('un lieu plus loin que la dernière étape : à la fin', () => {
        const place = bestPlace(steps, at(2500), false);
        expect(place).toMatchObject({ index: 3, atEnd: true });
        expect(place.added).toBeCloseTo(500, -1);
        expect(place.total).toBeCloseTo(2500, -2);
    });

    it('un lieu sur le chemin : entre ses deux voisines, sans détour', () => {
        const place = bestPlace(steps, at(400), false);
        expect(place).toMatchObject({ index: 1, atEnd: false });
        expect(place.added).toBeCloseTo(0, 0);
        expect(bestPlace(steps, at(1500), false).index).toBe(2);
    });

    it('jamais avant le départ', () => {
        expect(bestPlace(steps, at(-300), false)).toMatchObject({ index: 1, atEnd: false });
    });

    it('à peine plus court ailleurs : l\'ordre de marche est gardé', () => {
        // À la fin : 80 m. Entre 2 et 3 : presque rien, mais moins de 100 m de gagnés.
        expect(bestPlace(steps, at(1920), false).atEnd).toBe(true);
        // À la fin : 1 118 m. Entre 2 et 3 : 1 236 m.
        expect(bestPlace(steps, at(1500, 1000), false).atEnd).toBe(true);
    });

    it('en boucle, la fin compte le retour au départ', () => {
        const square = [at(0), at(1000), at(1000, 1000)];
        const place = bestPlace(square, at(0, 1000), true);
        expect(place.atEnd).toBe(true);
        expect(place.total).toBeCloseTo(4000, -2);
    });

    it('aucune étape, ou une seule : à la fin', () => {
        expect(bestPlace([], at(0), false)).toMatchObject({ index: 0, atEnd: true, added: 0 });
        expect(bestPlace([at(0)], at(500), false)).toMatchObject({ index: 1, atEnd: true });
    });
});
