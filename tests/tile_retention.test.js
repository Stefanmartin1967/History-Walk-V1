// @vitest-environment jsdom
// Tuiles CARTO : 30 jours au plus sur l'appareil (tile-cache-plugin.mjs et
// tile-retention.js, 27/12/2026).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tileAgePlugin } from '../scripts/tile-cache-plugin.mjs';
import { dropOldTiles } from '../src/tile-retention.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 27);
const URL_ = 'https://a.basemaps.cartocdn.com/rastertiles/voyager/1/1/1.png';
const tile = (at) => new Response('x', { headers: at === undefined ? {} : { 'x-hw-kept': String(at) } });

let store;
beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    localStorage.clear();
    store = new Map();
    const cache = {
        match: async (r) => store.get(r.url ?? r),
        keys: async () => [...store.keys()].map((url) => ({ url })),
        delete: async (r) => store.delete(r.url),
    };
    vi.stubGlobal('caches', { open: async () => cache, has: async () => true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('service worker : âge des tuiles', () => {
    const fetchAs = async () => {
        const state = {};
        const request = new Request(URL_);
        const sent = await tileAgePlugin.requestWillFetch({ request, state });
        const saved = await tileAgePlugin.cacheWillUpdate({ response: new Response('x', { status: 200 }), state });
        return { sent, request, at: Number(saved.headers.get('x-hw-kept')) };
    };

    it('tuile nouvelle : redemandée au serveur, datée du jour', async () => {
        const { sent, at } = await fetchAs();
        expect(sent.cache).toBe('no-cache');
        expect(at).toBe(NOW);
    });

    it('tuile de 3 jours : garde sa date, le cache HTTP a pu répondre', async () => {
        store.set(URL_, tile(NOW - 3 * DAY));
        const { sent, request, at } = await fetchAs();
        expect(sent).toBe(request);
        expect(at).toBe(NOW - 3 * DAY);
    });

    it('tuile de 8 jours : confirmée par le serveur, ses 30 jours repartent', async () => {
        store.set(URL_, tile(NOW - 8 * DAY));
        const { sent, at } = await fetchAs();
        expect(sent.cache).toBe('no-cache');
        expect(at).toBe(NOW);
    });

    it('montre une tuile de 29 jours, pas une de 30 ni une sans date', async () => {
        const use = (cachedResponse) => tileAgePlugin.cachedResponseWillBeUsed({ cachedResponse });
        expect(await use(tile(NOW - 29 * DAY))).not.toBeNull();
        expect(await use(tile(NOW - 30 * DAY))).toBeNull();
        expect(await use(tile())).toBeNull();
        expect(await use(undefined)).toBeNull();
    });

    it('ne garde pas une réponse en erreur', async () => {
        expect(await tileAgePlugin.cacheWillUpdate({ response: new Response('', { status: 404 }), state: {} })).toBeNull();
    });
});

describe("à l'ouverture : les tuiles trop vieilles quittent l'appareil", () => {
    it('efface 30 jours et plus, et les tuiles sans date ; une fois par jour', async () => {
        store.set('jeune', tile(NOW - 29 * DAY));
        store.set('vieille', tile(NOW - 30 * DAY));
        store.set('sans-date', tile());
        await dropOldTiles();
        expect([...store.keys()]).toEqual(['jeune']);
        await dropOldTiles(NOW + DAY / 2);
        expect(store.size).toBe(1);
        await dropOldTiles(NOW + DAY);
        expect(store.size).toBe(0);
    });
});
