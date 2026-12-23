// La marque d'un lieu créé sur le terrain (19/12/2026, terrain-mark.js).
import { describe, it, expect } from 'vitest';
import {
    newTerrainMark, validatedTerrainMark, terrainMark, terrainMarkText,
    circuitToJoin, forgetCircuitMark, END, TERRAIN_KEYS,
} from '../src/terrain-mark.js';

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

    it('validé : visible, la date à null ; le circuit reste pour « À traiter » (19/12/2026)', () => {
        expect(validatedTerrainMark()).toEqual({ introuvableCarte: false, terrainDate: null });
    });

    it('lit la marque dans l\'overlay d\'abord ; null = plus de marque', () => {
        const f = { properties: { terrainDate: '2026-12-19', terrainCircuit: 'Boucle', userData: {} } };
        expect(terrainMark(f)).toEqual({ date: '2026-12-19', circuitId: null, circuit: 'Boucle' });
        f.properties.userData.terrainDate = null;
        expect(terrainMark(f)).toBeNull();
        expect(terrainMark({ properties: { introuvableCarte: true } })).toBeNull();
    });

    it('pendant un suivi, la prochaine étape retenue (PR C2) ; END : toutes passées', () => {
        expect(newTerrainMark({ id: 'c1', name: 'Boucle', nextStep: 'HW-5' }, at)).toMatchObject({ terrainNextStep: 'HW-5' });
        expect(newTerrainMark({ id: 'c1', name: 'Boucle', nextStep: END }, at).terrainNextStep).toBe(END);
        expect('terrainNextStep' in newTerrainMark({ id: 'c1', name: 'Boucle', nextStep: null }, at)).toBe(false);
        expect(TERRAIN_KEYS).toContain('terrainNextStep');
    });

    it('validé, le circuit retenu : à ajouter ; encore daté ou sans circuit : non', () => {
        const f = { properties: { terrainCircuitId: 'c1', terrainCircuit: 'Boucle', terrainNextStep: 'HW-5', userData: { terrainDate: null } } };
        expect(circuitToJoin(f)).toEqual({ circuitId: 'c1', circuit: 'Boucle', nextStep: 'HW-5' });
        expect(circuitToJoin({ properties: { terrainDate: '2026-12-19', terrainCircuitId: 'c1' } })).toBeNull();
        expect(circuitToJoin({ properties: { Nom: 'X' } })).toBeNull();
        // « Ajouter ici » fait ou « Ne pas ajouter » : le circuit oublié.
        Object.assign(f.properties.userData, forgetCircuitMark());
        expect(circuitToJoin(f)).toBeNull();
    });

    it('le texte de la fiche', () => {
        expect(terrainMarkText({ date: '2026-12-19', circuit: 'Boucle' })).toBe('Créé sur le terrain le 19/12/2026, pendant « Boucle »');
        expect(terrainMarkText({ date: '2026-12-19', circuit: null })).toBe('Créé sur le terrain le 19/12/2026');
    });
});
