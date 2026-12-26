// @vitest-environment jsdom
// Ouvrir Maps ou OSM copie les coordonnées du lieu (Stefan, 26/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const showToast = vi.hoisted(() => vi.fn());
vi.mock('../src/toast.js', () => ({ showToast }));

import { copyCoordsForMap } from '../src/copy-coords.js';

const setClipboard = (writeText) => Object.defineProperty(navigator, 'clipboard', { value: writeText && { writeText }, configurable: true });

beforeEach(() => {
    showToast.mockClear();
    delete document.execCommand;
    setClipboard(null);
});

describe('copyCoordsForMap', () => {
    it('copie tout de suite « lat, lng », et le dit', () => {
        const setData = vi.fn();
        document.execCommand = () => {
            const e = new Event('copy', { bubbles: true, cancelable: true });
            e.clipboardData = { setData };
            document.dispatchEvent(e);
            return true;
        };
        copyCoordsForMap(50.4154891, 4.4621114);
        expect(setData).toHaveBeenCalledWith('text/plain', '50.415489, 4.462111');
        expect(showToast.mock.calls[0][0]).toBe('Coordonnées copiées : 50.415489, 4.462111');
    });

    it('sinon par le presse-papiers du navigateur', async () => {
        const write = vi.fn(() => Promise.resolve());
        setClipboard(write);
        copyCoordsForMap(33.8, 10.9);
        await Promise.resolve();
        expect(write).toHaveBeenCalledWith('33.800000, 10.900000');
        expect(showToast).toHaveBeenCalledTimes(1);
    });

    it('copie refusée ou coordonnées absentes : aucun message, aucune erreur', async () => {
        copyCoordsForMap(33.8, 10.9);
        setClipboard(() => Promise.reject(new Error('non')));
        copyCoordsForMap(33.8, 10.9);
        copyCoordsForMap(undefined, undefined);
        await new Promise((r) => setTimeout(r));
        expect(showToast).not.toHaveBeenCalled();
    });
});
