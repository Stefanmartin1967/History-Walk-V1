// Barre du drapeau d'accès (PC) : coordonnées collées, pré-pose, Annuler.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
    suggest: vi.fn(), erase: vi.fn(), update: vi.fn(), toast: vi.fn(), confirm: vi.fn(), marker: null, mapClick: null,
}));

vi.mock('leaflet', () => {
    const marker = (start) => {
        const on = {};
        let at = { lat: start[0], lng: start[1] };
        m.marker = {
            fire: (name) => on[name]?.(),
            on: (name, fn) => { on[name] = fn; },
            getLatLng: () => at,
            setLatLng: (p) => { at = Array.isArray(p) ? { lat: p[0], lng: p[1] } : p; },
            setIcon: vi.fn(), remove: vi.fn(),
            addTo() { return this; },
        };
        return m.marker;
    };
    return { default: {
        marker, divIcon: (o) => o,
        polyline: () => ({ addTo() { return this; }, setLatLngs: vi.fn(), remove: vi.fn() }),
        DomEvent: { disableClickPropagation: vi.fn(), disableScrollPropagation: vi.fn() },
    } };
});
vi.mock('../src/map.js', () => ({ map: {
    on: (_, fn) => { m.mapClick = fn; }, off: vi.fn(), panTo: vi.fn(), getContainer: () => document.body,
} }));
vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f.properties.HW_ID, getPoiName: () => 'Chapelle', updatePoiData: m.update,
}));
vi.mock('../src/utils.js', async (orig) => ({ ...await orig(), getAccessPoint: (f) => f.properties.accessPoint || null }));
vi.mock('../src/toast.js', () => ({ showToast: m.toast }));
vi.mock('../src/modal.js', () => ({ showConfirm: m.confirm }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/access-point.js', () => ({
    suggestAccessPoint: m.suggest, eraseAccessPoint: m.erase, getAccessPointStatus: () => undefined,
}));

const { startAccessPointPlacement } = await import('../src/access-point-editor.js');

const poi = (id = 'P1', accessPoint) => ({
    geometry: { coordinates: [4.4763, 50.4511] }, properties: { HW_ID: id, accessPoint },
});
const $ = (sel) => document.querySelector(sel);
const click = (act) => $(`[data-act="${act}"]`).click();
const paste = (text) => { $('[data-coords]').value = text; $('[data-coords]').dispatchEvent(new Event('input')); };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('barre du drapeau', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        vi.clearAllMocks();
        m.suggest.mockResolvedValue({ status: 'osm', coords: [4.4764, 50.4512], distance: 12 });
    });

    it('des coordonnées collées placent le drapeau, Enregistrer les garde', async () => {
        startAccessPointPlacement(poi());
        paste('50.4510692, 4.4765867');
        expect(m.marker.getLatLng()).toEqual({ lat: 50.4510692, lng: 4.4765867 });
        expect(m.update).not.toHaveBeenCalled();
        click('save');
        await settle();
        expect(m.update).toHaveBeenCalledWith('P1', 'accessPoint', [4.4765867, 50.4510692]);
        expect(m.update).toHaveBeenCalledWith('P1', 'accessPointStatus', 'moved');
    });

    it.each(['n\'importe quoi', '4.4765867, 50.4510692', '33.818887, 10.789256'])('refuse « %s » et bloque Enregistrer', (text) => {
        startAccessPointPlacement(poi());
        paste(text);
        expect($('.ap-bar-says').textContent).not.toBe('');
        expect(m.marker.getLatLng()).toEqual({ lat: 50.4511, lng: 4.4763 });
        click('save');
        expect(m.update).not.toHaveBeenCalled();
        expect($('.ap-bar')).not.toBeNull();
    });

    it('glisser le drapeau ou cliquer la carte vide le champ', () => {
        startAccessPointPlacement(poi());
        paste('texte');
        m.marker.fire('drag');
        expect($('[data-coords]').value).toBe('');
        expect($('[data-coords]').getAttribute('aria-invalid')).toBe('false');
        paste('texte');
        m.mapClick({ latlng: { lat: 50.452, lng: 4.477 } });
        expect($('.ap-bar-says').textContent).toBe('');
        expect(m.marker.getLatLng()).toEqual({ lat: 50.452, lng: 4.477 });
    });

    it('pré-poser puis Annuler n\'écrit rien', async () => {
        startAccessPointPlacement(poi());
        click('prepop');
        await settle();
        expect(m.marker.getLatLng()).toEqual({ lat: 50.4512, lng: 4.4764 });
        click('cancel');
        expect(m.update).not.toHaveBeenCalled();
        expect(m.erase).not.toHaveBeenCalled();
        expect($('.ap-bar')).toBeNull();
    });

    it('pré-poser puis Enregistrer garde la proposition OSM', async () => {
        startAccessPointPlacement(poi());
        click('prepop');
        await settle();
        click('save');
        await settle();
        expect(m.update).toHaveBeenCalledWith('P1', 'accessPoint', [4.4764, 50.4512]);
        expect(m.update).toHaveBeenCalledWith('P1', 'accessPointStatus', 'osm');
    });

    it('une réponse OSM tardive ne touche pas le drapeau d\'un autre lieu', async () => {
        let answer;
        m.suggest.mockReturnValue(new Promise((r) => { answer = r; }));
        startAccessPointPlacement(poi('P1'));
        click('prepop');
        startAccessPointPlacement(poi('P2'));
        answer({ status: 'osm', coords: [4.48, 50.46], distance: 40 });
        await settle();
        expect(m.marker.getLatLng()).toEqual({ lat: 50.4511, lng: 4.4763 });
        expect(m.toast).not.toHaveBeenCalled();
        expect($('[data-act="prepop"]').disabled).toBe(false);
    });
});
