// La marque d'un lieu créé sur le terrain (19/12/2026, terrain-mark.js).
import { describe, it, expect } from 'vitest';
import { newTerrainMark, validatedTerrainMark, terrainMark, terrainMarkText } from '../src/terrain-mark.js';

const at = new Date(2026, 11, 19, 15, 30);

describe('terrain-mark', () => {
    it('pendant un suivi : caché, la date du jour, le circuit suivi', () => {
        expect(newTerrainMark({ id: 'c1', name: 'Boucle' }, at)).toEqual({
            introuvableCarte: true, terrainDate: '2026-12-19', terrainCircuitId: 'c1', terrainCircuit: 'Boucle',
        });
    });

    it('sans suivi : caché, la date seule', () => {
        expect(newTerrainMark(null, at)).toEqual({ introuvableCarte: true, terrainDate: '2026-12-19' });
    });

    it('validé : visible, la marque à null', () => {
        expect(validatedTerrainMark()).toEqual({
            introuvableCarte: false, terrainDate: null, terrainCircuitId: null, terrainCircuit: null,
        });
    });

    it('lit la marque dans l\'overlay d\'abord ; null = plus de marque', () => {
        const f = { properties: { terrainDate: '2026-12-19', terrainCircuit: 'Boucle', userData: {} } };
        expect(terrainMark(f)).toEqual({ date: '2026-12-19', circuitId: null, circuit: 'Boucle' });
        f.properties.userData.terrainDate = null;
        expect(terrainMark(f)).toBeNull();
        expect(terrainMark({ properties: { introuvableCarte: true } })).toBeNull();
    });

    it('le texte de la fiche', () => {
        expect(terrainMarkText({ date: '2026-12-19', circuit: 'Boucle' })).toBe('Créé sur le terrain le 19/12/2026, pendant « Boucle »');
        expect(terrainMarkText({ date: '2026-12-19', circuit: null })).toBe('Créé sur le terrain le 19/12/2026');
    });
});
