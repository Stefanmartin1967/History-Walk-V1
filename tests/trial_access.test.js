// @vitest-environment jsdom
// Lien d'essai : les destinations pas encore publiées, sans être admin (28/12/2026).
import { describe, it, expect, beforeEach } from 'vitest';
import { state } from '../src/state.js';
import { sha256Hex } from '../src/sha256.js';
import { hasTrialAccess, canSeeDestination, readTrialLink } from '../src/trial-access.js';

const DRAFT = { status: 'draft' };
const open = async (query) => {
    history.replaceState({ garde: 1 }, '', `/${query}#carte`);
    await readTrialLink(await sha256Hex('bon-mot'));
};

describe("lien d'essai", () => {
    beforeEach(() => { localStorage.clear(); state.isAdmin = false; });

    it('visiteur : un brouillon reste caché, une destination publiée se voit', () => {
        expect(canSeeDestination(DRAFT)).toBe(false);
        expect(canSeeDestination(undefined)).toBe(false);
        expect(canSeeDestination({ status: 'published' })).toBe(true);
    });

    it("le bon mot : l'appareil s'en souvient, sans devenir admin ; le lien part, le reste de l'adresse reste", async () => {
        await open('?map=charleroi&essai=bon-mot');
        expect(canSeeDestination(DRAFT)).toBe(true);
        expect(state.isAdmin).toBe(false);
        expect(location.search).toBe('?map=charleroi');
        expect(location.hash).toBe('#carte');
        expect(history.state).toEqual({ garde: 1 });
        await open('');
        expect(hasTrialAccess()).toBe(true);
    });

    it('un autre mot ne change rien ; « fin » retire l\'accès', async () => {
        await open('?essai=autre');
        expect(hasTrialAccess()).toBe(false);
        await open('?essai=bon-mot');
        await open('?essai=fin');
        expect(hasTrialAccess()).toBe(false);
    });
});
