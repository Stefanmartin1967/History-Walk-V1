// @vitest-environment jsdom
// Les mises à jour, une fois Heripia ouverte (app-update.js).

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ toast: vi.fn(), follow: false }));
vi.mock('../src/toast.js', () => ({ showToast: h.toast }));
vi.mock('../src/mobile-state.js', () => ({ isFollowActive: () => h.follow }));

let u;
let visible;

beforeEach(async () => {
    vi.resetModules();
    h.toast.mockClear();
    h.follow = false;
    visible = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
    u = await import('../src/app-update.js');
});

describe('la recherche d\'une nouvelle version', () => {
    const turn = (state) => { visible = state; document.dispatchEvent(new Event('visibilitychange')); };

    it('à chaque retour sur Heripia, pas en la quittant', () => {
        const update = vi.fn(async () => {});
        u.checkUpdatesOnReturn({ update });
        turn('hidden');
        expect(update).not.toHaveBeenCalled();
        turn('visible');
        turn('hidden');
        turn('visible');
        expect(update).toHaveBeenCalledTimes(2);
    });

    it('en cliquant dans la fenêtre restée visible, au plus une fois par minute', () => {
        vi.useFakeTimers();
        const update = vi.fn(async () => {});
        u.checkUpdatesOnReturn({ update });
        const focus = () => window.dispatchEvent(new Event('focus'));
        focus();
        expect(update).not.toHaveBeenCalled(); // la page vient de chercher
        vi.advanceTimersByTime(60_000);
        focus();
        focus();
        expect(update).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(60_000);
        focus();
        expect(update).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
    });

    it('hors ligne : rien ne casse', async () => {
        const update = vi.fn(() => Promise.reject(new Error('offline')));
        u.checkUpdatesOnReturn({ update });
        turn('visible');
        await Promise.resolve();
        expect(update).toHaveBeenCalled();
        expect(() => u.checkUpdatesOnReturn(undefined)).not.toThrow();
    });
});

describe('l\'annonce', () => {
    it('« Recharger » applique la nouvelle version ; le Menu la garde', () => {
        const apply = vi.fn();
        expect(u.isUpdateReady()).toBe(false);
        u.offerUpdate(apply);
        expect(u.isUpdateReady()).toBe(true);
        const [message, , , action] = h.toast.mock.calls[0];
        expect(message).toContain('Mise à jour disponible');
        action.onClick();
        u.applyUpdate();
        expect(apply).toHaveBeenCalledTimes(2);
    });

    it('le menu Outils du PC montre « Mettre à jour », qui l\'applique', () => {
        document.body.innerHTML = '<button id="btn-app-update" class="is-hidden"></button>';
        const apply = vi.fn();
        u.offerUpdate(apply);
        const entry = document.getElementById('btn-app-update');
        expect(entry.classList.contains('is-hidden')).toBe(false);
        entry.click();
        expect(apply).toHaveBeenCalledTimes(1);
        document.body.innerHTML = '';
    });

    it('pendant un suivi, elle attend la fin, et ne vient qu\'une fois', () => {
        h.follow = true;
        u.offerUpdate(vi.fn());
        expect(h.toast).not.toHaveBeenCalled();
        h.follow = false;
        u.announceUpdate();
        u.announceUpdate();
        expect(h.toast).toHaveBeenCalledTimes(1);
    });

    it('la même version signalée deux fois ne s\'annonce qu\'une ; une plus récente, de nouveau', () => {
        const v1 = {};
        u.offerUpdate(vi.fn(), v1);
        u.offerUpdate(vi.fn(), v1);
        expect(h.toast).toHaveBeenCalledTimes(1);
        u.offerUpdate(vi.fn(), {});
        expect(h.toast).toHaveBeenCalledTimes(2);
    });

    it('sans nouvelle version, la fin d\'un suivi ne dit rien', () => {
        u.announceUpdate();
        expect(h.toast).not.toHaveBeenCalled();
    });
});
