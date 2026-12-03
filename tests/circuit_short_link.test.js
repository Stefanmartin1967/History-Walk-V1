// Lien court d'un circuit dans le partage (src/circuit-short-link.js).
import { describe, it, expect, vi, afterEach } from 'vitest';

const fetchMock = vi.fn();
vi.mock('../src/net.js', () => ({ fetchWithTimeout: (...a) => fetchMock(...a) }));

const { findShortLinkName, getCircuitShortLinkUrl } = await import('../src/circuit-short-link.js');

const links = [
    { nom: 'rym-beach', destination: 'djerba', circuit: 'HW-01M28' },
    { nom: 'mazraia', destination: 'djerba', circuit: 'HW-1771320398895' },
    { nom: 'Mal Forme', destination: 'djerba', circuit: 'HW-BAD' },
];

describe('findShortLinkName', () => {
    it('trouve le nom par destination et ID du circuit', () => {
        expect(findShortLinkName(links, 'djerba', 'HW-1771320398895')).toBe('mazraia');
    });
    it('null si autre destination, circuit absent ou nom mal formé', () => {
        expect(findShortLinkName(links, 'charleroi', 'HW-01M28')).toBeNull();
        expect(findShortLinkName(links, 'djerba', 'HW-AUTRE')).toBeNull();
        expect(findShortLinkName(links, 'djerba', 'HW-BAD')).toBeNull();
        expect(findShortLinkName(undefined, 'djerba', 'HW-01M28')).toBeNull();
    });
});

describe('getCircuitShortLinkUrl', () => {
    afterEach(() => fetchMock.mockReset());

    it('donne https://<site>/c/<nom>/', async () => {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ liens: links }) });
        expect(await getCircuitShortLinkUrl('djerba', 'HW-01M28', 'https://heripia.com'))
            .toBe('https://heripia.com/c/rym-beach/');
    });
    it('null (donc lien long) si le fichier est injoignable', async () => {
        fetchMock.mockRejectedValue(new Error('offline'));
        expect(await getCircuitShortLinkUrl('djerba', 'HW-01M28', 'https://heripia.com')).toBeNull();
        fetchMock.mockResolvedValue({ ok: false });
        expect(await getCircuitShortLinkUrl('djerba', 'HW-01M28', 'https://heripia.com')).toBeNull();
    });
});
