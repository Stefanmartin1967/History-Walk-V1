// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// 18/10/2026 — l'éditeur n'enregistre que les champs MODIFIÉS sur une fiche
// publiée. Avant, il recopiait tout le formulaire (~25 champs) dans l'overlay
// `userData`, qui prime sur le fichier publié : corriger les horaires figeait
// aussi nom, catégorie, source… et l'utilisateur ne recevait plus aucune
// correction publiée ensuite par l'admin sur cette fiche.
// On exerce le vrai formulaire (DOM jsdom) et la vraie persistance
// (poi-persistence.js), seule la base IndexedDB est simulée.

vi.mock('leaflet', () => ({ default: {} }));
vi.mock('../src/map.js', () => ({ map: {}, startMarkerDrag: vi.fn(), refreshMapMarkers: vi.fn() }));
vi.mock('../src/state.js', () => {
    const mod = {
        state: {
            loadedFeatures: [], customFeatures: [], userData: {}, currentMapId: 'djerba',
            isAdmin: false, currentCircuit: null, currentFeatureId: null,
        },
        POI_CATEGORIES: ['Café', 'Mosquée'],
        APP_VERSION: 'test',
        DEFAULT_MAP_ID: 'djerba',
        getActiveDestinationCountry: vi.fn(() => 'tn'),
        getActiveDestinationName: () => 'Djerba',
    };
    mod.getActiveMapId = () => mod.state.currentMapId;
    return mod;
});
vi.mock('../src/zones.js', () => ({ zonesData: null, zoneCacheGet: () => undefined, zoneCacheSet: () => {} }));
vi.mock('../src/utils.js', async (importOriginal) => ({
    ...(await importOriginal()),
    getZoneFromCoords: () => 'Houmt Souk',
}));
vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f?.properties?.HW_ID,
    updatePoiCoordinates: vi.fn(() => Promise.resolve()),
    updatePoiData: vi.fn(),
    addPoiFeature: vi.fn(),
    applyFilters: vi.fn(),
    getFilteredFeatures: vi.fn(() => []),
}));
vi.mock('../src/events.js', () => ({ eventBus: { on: vi.fn(), emit: vi.fn() } }));
vi.mock('../src/database.js', () => ({
    saveAppState: vi.fn(() => Promise.resolve()),
    savePoiData: vi.fn(() => Promise.resolve()),
    deletePoiData: vi.fn(() => Promise.resolve()),
    replacePoiData: vi.fn(() => Promise.resolve()),
}));
vi.mock('../src/gist-sync.js', () => ({ schedulePush: vi.fn() }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: vi.fn(), closeDetailsPanel: vi.fn() }));
vi.mock('../src/modal.js', () => ({
    // La vraie modale V2 injecte en-tête, corps et pied : on fait pareil, à plat.
    openHwModal: ({ subheader = '', body = '', footer = '' }) => {
        document.body.innerHTML = `<div class="hw-modal-overlay is-active"><div class="hw-modal">
            <div class="hw-modal-header"><button class="hw-modal-close"></button></div>
            ${subheader}${body}<div class="hw-modal-footer">${footer}</div></div></div>`;
    },
    closeHwModal: vi.fn(() => { document.body.innerHTML = ''; }),
    showConfirm: vi.fn(() => Promise.resolve(false)),
    suspendHwModal: vi.fn(),
    resumeHwModal: vi.fn(),
}));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/help-popover.js', () => ({
    configureHelp: vi.fn(),
    helpButton: () => document.createElement('button'),
    helpInline: () => document.createElement('span'),
}));
vi.mock('../src/help-content.js', () => ({
    GUIDE_LIEU: {}, HELP_LIEU_ZONE: {}, HELP_LIEU_CATEGORIE: {}, HELP_LIEU_SOURCE: {},
}));
vi.mock('../src/work-photos.js', () => ({
    getWorkPhotosById: () => [], getKeptWorkPhotosById: () => [], setWorkPhotoKept: vi.fn(),
    uploadWorkPhoto: vi.fn(), loadWorkPhotoBlob: vi.fn(),
}));
vi.mock('../src/suggestion-email.js', () => ({ buildNewPlaceSuggestion: vi.fn(() => ({ url: '' })) }));
vi.mock('../src/github-sync.js', () => ({
    getStoredToken: vi.fn(() => null), uploadFileToGitHub: vi.fn(), deleteFileFromGitHub: vi.fn(),
}));
vi.mock('../src/note-sync.js', () => ({ noteEdited: vi.fn(() => Promise.resolve('push')) }));

import { state, getActiveDestinationCountry } from '../src/state.js';
import { updatePoiCoordinates } from '../src/data.js';
import { savePoiData } from '../src/database.js';
import { closeHwModal } from '../src/modal.js';
import { eventBus } from '../src/events.js';
import { getStoredToken } from '../src/github-sync.js';
import { noteEdited } from '../src/note-sync.js';
import { getPoiProp } from '../src/utils.js';
import { RichEditor } from '../src/richEditor.js';

const ID = 'HW-01TESTCAFE0000000000000000';

function publishedCafe(extra = {}) {
    return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [10.85, 33.87] },
        properties: {
            HW_ID: ID, 'Nom du site FR': 'Café Test', 'Catégorie': 'Café',
            Source: 'Relevé 2025', Horaires: '7h-20h', 'Téléphone': '+216 75 650 000',
            ...extra,
        },
    };
}

const field = (id) => document.getElementById(id);
function type(id, value) {
    const el = field(id);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function save() {
    field('btn-save-rich-poi').click();
    await vi.waitFor(() => expect(closeHwModal).toHaveBeenCalled());
}

beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    state.loadedFeatures = [];
    state.customFeatures = [];
    state.userData = {};
    state.isAdmin = false;
    vi.mocked(getStoredToken).mockReturnValue(null);
});

describe('fiche publiée : seuls les champs modifiés entrent dans l\'overlay', () => {
    it('visiteur : corrige les horaires → overlay = horaires seuls, une correction admin ultérieure lui parvient', async () => {
        const f = publishedCafe();
        state.loadedFeatures = [f];

        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        await save();

        expect(state.userData[ID]).toEqual({ Horaires: '8h-12h' });
        expect(savePoiData).toHaveBeenCalledWith('djerba', ID, { Horaires: '8h-12h' });

        // L'admin corrige ensuite la source dans le fichier publié : le visiteur
        // la voit (avant, sa copie gelée « Relevé 2025 » la masquait).
        f.properties.Source = 'Relevé 2026';
        expect(getPoiProp(f, 'Source')).toBe('Relevé 2026');
        expect(getPoiProp(f, 'Horaires')).toBe('8h-12h');
    });

    it('admin : même règle — overlay = champ modifié seul, le Control Center est prévenu', async () => {
        state.isAdmin = true;
        state.loadedFeatures = [publishedCafe()];

        await RichEditor.openForEdit(ID);
        type('rich-poi-source', 'Relevé 2026');
        await save();

        expect(state.userData[ID]).toEqual({ Source: 'Relevé 2026' });
        expect(eventBus.emit).toHaveBeenCalledWith('admin:poi-edited', { id: ID, type: 'update' });
    });

    it('enregistrer sans rien changer n\'écrit rien (pas d\'overlay vide)', async () => {
        state.loadedFeatures = [publishedCafe()];

        await RichEditor.openForEdit(ID);
        await save();

        expect(state.userData[ID]).toBeUndefined();
        expect(savePoiData).not.toHaveBeenCalled();
    });

    it('un champ modifié puis remis à sa valeur d\'origine n\'est pas écrit', async () => {
        state.loadedFeatures = [publishedCafe()];

        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        type('rich-poi-hours', '7h-20h');
        await save();

        expect(state.userData[ID]).toBeUndefined();
    });

    it('overlay déjà présent : le champ modifié s\'y ajoute, le reste de l\'overlay est conservé', async () => {
        const f = publishedCafe();
        state.loadedFeatures = [f];
        state.userData[ID] = { vu: true, photos: ['p1.jpg'] };
        f.properties.userData = state.userData[ID];

        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        await save();

        expect(state.userData[ID]).toEqual({ vu: true, photos: ['p1.jpg'], Horaires: '8h-12h' });
    });

    it('visiteur, description officielle masquée laissée vide : rien d\'écrit sur la description', async () => {
        state.loadedFeatures = [publishedCafe({ description: 'Texte de travail non publié.' })];

        await RichEditor.openForEdit(ID);
        expect(field('rich-poi-desc-long').value).toBe('');
        type('rich-poi-hours', '8h-12h');
        await save();

        expect(state.userData[ID]).toEqual({ Horaires: '8h-12h' });
    });

    it('visiteur, description masquée : il écrit la sienne → enregistrée', async () => {
        state.loadedFeatures = [publishedCafe({ description: 'Texte de travail non publié.' })];

        await RichEditor.openForEdit(ID);
        type('rich-poi-desc-long', 'Ma description.');
        await save();

        expect(state.userData[ID]).toEqual({ description: 'Ma description.' });
    });

    it('visiteur qui colle une référence OSM : osm_ref écrit, « OSM vérifié » et sa date (admin) non', async () => {
        state.loadedFeatures = [publishedCafe()];

        await RichEditor.openForEdit(ID);
        type('rich-poi-osm-ref', 'https://www.openstreetmap.org/node/123456');
        await save();

        expect(state.userData[ID]).toEqual({ osm_ref: 'node/123456' });
    });

    it('admin qui colle une référence OSM : osm_ref + osmChecked + date du jour', async () => {
        state.isAdmin = true;
        state.loadedFeatures = [publishedCafe()];

        await RichEditor.openForEdit(ID);
        type('rich-poi-osm-ref', 'https://www.openstreetmap.org/node/123456');
        await save();

        expect(state.userData[ID]).toEqual({
            osm_ref: 'node/123456', osmChecked: true, osmCheckedDate: new Date().toISOString().slice(0, 10),
        });
    });
});

describe('note privée (heripia-travail) sur une fiche publiée', () => {
    it('note inchangée : rien envoyé (l\'envoyer « undefined » effacerait celle du dépôt)', async () => {
        vi.mocked(getStoredToken).mockReturnValue('fake-token');
        const f = publishedCafe();
        state.loadedFeatures = [f];
        state.userData[ID] = { notes: 'Note existante' };
        f.properties.userData = state.userData[ID];

        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        await save();

        expect(noteEdited).not.toHaveBeenCalled();
        expect(state.userData[ID]).toEqual({ notes: 'Note existante', Horaires: '8h-12h' });
    });

    it('note modifiée : envoyée', async () => {
        vi.mocked(getStoredToken).mockReturnValue('fake-token');
        const f = publishedCafe();
        state.loadedFeatures = [f];
        state.userData[ID] = { notes: 'Note existante' };
        f.properties.userData = state.userData[ID];

        await RichEditor.openForEdit(ID);
        type('rich-poi-notes', 'Note revue');
        await save();

        expect(noteEdited).toHaveBeenCalledWith(ID);
    });
});

describe('lieu local (custom) : enregistrement complet, inchangé', () => {
    it('écrit tout le formulaire dans le lieu lui-même, pas dans l\'overlay', async () => {
        const f = publishedCafe();
        state.loadedFeatures = [f];
        state.customFeatures = [f];

        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        await save();

        expect(f.properties.Horaires).toBe('8h-12h');
        // Champs non touchés réécrits (comportement d'avant, voulu pour un lieu local).
        expect(f.properties['Nom du site FR']).toBe('Café Test');
        expect(f.properties.Source).toBe('Relevé 2025');
        // Seuls les champs perso (notes…) vont dans l'overlay d'un lieu local.
        expect(state.userData[ID]?.Horaires).toBeUndefined();
        expect(state.userData[ID]?.Source).toBeUndefined();
    });
});

// 19/12/2026 — le téléphone crée un lieu avec l'éditeur du PC (essai de la
// Belle-Motte : « Nouveau Lieu » était à effacer, puis « Éditer » à toucher).
// La carte du téléphone pose elle-même la fiche du lieu créé (onCreated).
function pick(id, value) {
    const el = field(id);
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('création d\'un lieu', () => {
    let addPoiFeature;
    let openDetailsPanel;
    beforeEach(async () => {
        ({ addPoiFeature } = await import('../src/data.js'));
        ({ openDetailsPanel } = await import('../src/ui-details.js'));
        addPoiFeature.mockImplementation(async (f) => { state.loadedFeatures.push(f); });
    });

    it('le nom vide ; enregistré, onCreated reçoit le lieu, à la place de sa fiche', async () => {
        const onCreated = vi.fn();
        RichEditor.openForCreate(33.8, 10.9, [], { onCreated });
        expect(field('rich-poi-name-fr').value).toBe('');
        type('rich-poi-name-fr', 'Puits du chemin');
        pick('rich-poi-category', 'Mosquée'); // la catégorie est demandée, comme sur PC
        await save();
        expect(addPoiFeature).toHaveBeenCalledTimes(1);
        const created = addPoiFeature.mock.calls[0][0];
        expect(created.properties['Nom du site FR']).toBe('Puits du chemin');
        expect(created.geometry.coordinates).toEqual([10.9, 33.8]);
        expect(onCreated).toHaveBeenCalledWith(state.loadedFeatures.indexOf(created));
        expect(openDetailsPanel).not.toHaveBeenCalled();
    });

    it('lieu de terrain (admin) : caché aux visiteurs d\'office, avec la date et le circuit suivi', async () => {
        state.isAdmin = true;
        RichEditor.openForCreate(33.8, 10.9, [], { onCreated: vi.fn(), terrain: { circuit: { id: 'c1', name: 'Boucle du phare' } } });
        expect(field('rich-poi-mapmissing').getAttribute('aria-checked')).toBe('true');
        type('rich-poi-name-fr', 'Puits du chemin');
        pick('rich-poi-category', 'Mosquée');
        await save();
        const p = addPoiFeature.mock.calls[0][0].properties;
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        expect(p.introuvableCarte).toBe(true);
        expect(p.terrainDate).toBe(today);
        expect(p.terrainCircuitId).toBe('c1');
        expect(p.terrainCircuit).toBe('Boucle du phare');
    });

    it('lieu de terrain sans suivi : la date seule', async () => {
        state.isAdmin = true;
        RichEditor.openForCreate(33.8, 10.9, [], { onCreated: vi.fn(), terrain: { circuit: null } });
        type('rich-poi-name-fr', 'Puits du chemin');
        pick('rich-poi-category', 'Mosquée');
        await save();
        const p = addPoiFeature.mock.calls[0][0].properties;
        expect(p.terrainDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect('terrainCircuitId' in p).toBe(false);
    });

    it('un visiteur : pas de lieu de terrain, son lieu n\'est pas caché', async () => {
        RichEditor.openForCreate(33.8, 10.9, [], { onCreated: vi.fn(), terrain: { circuit: null } });
        expect(field('rich-poi-mapmissing').getAttribute('aria-checked')).toBe('false');
        type('rich-poi-name-fr', 'Puits du chemin');
        pick('rich-poi-category', 'Mosquée');
        await save();
        const p = addPoiFeature.mock.calls[0][0].properties;
        expect(p.introuvableCarte).toBeFalsy();
        expect('terrainDate' in p).toBe(false);
    });

    it('sans onCreated (le PC) : la fiche du lieu créé s\'ouvre', async () => {
        RichEditor.openForCreate(33.8, 10.9, [], { onCreated: vi.fn() });
        RichEditor.openForCreate(33.8, 10.9);
        type('rich-poi-name-fr', 'Puits du chemin');
        pick('rich-poi-category', 'Mosquée'); // la catégorie est demandée, comme sur PC
        await save();
        expect(openDetailsPanel).toHaveBeenCalledWith(0);
    });
});

// 19/12/2026 — un lieu créé sur le terrain se valide comme un candidat Scout
// (note de conception « Saisie sur le terrain »).
describe('lieu de terrain : « Valider & enregistrer »', () => {
    const terrain = { introuvableCarte: true, terrainDate: '2026-12-19', terrainCircuitId: 'c1', terrainCircuit: 'Boucle du phare' };

    it('la ligne « Lieu de terrain à valider » dit quand et pendant quel circuit ; le bouton est là', async () => {
        state.isAdmin = true;
        state.loadedFeatures = [publishedCafe(terrain)];
        await RichEditor.openForEdit(ID);
        expect(field('rich-poi-terrain-row').hidden).toBe(false);
        expect(field('rich-poi-terrain-text').textContent).toContain('Créé sur le terrain le 19/12/2026, pendant « Boucle du phare »');
        expect(field('btn-validate-save-rich-poi').hidden).toBe(false);
    });

    it('lieu publié : validé, l\'overlay le rend visible et retire la date ; le circuit reste', async () => {
        state.isAdmin = true;
        state.loadedFeatures = [publishedCafe(terrain)];
        await RichEditor.openForEdit(ID);
        field('btn-validate-save-rich-poi').click();
        await vi.waitFor(() => expect(closeHwModal).toHaveBeenCalled());
        const f = state.loadedFeatures[0];
        expect(getPoiProp(f, 'introuvableCarte')).toBe(false);
        expect(getPoiProp(f, 'terrainDate')).toBeNull();
        // Le circuit reste : « À traiter » proposera de l'y ajouter (PR C2).
        expect(getPoiProp(f, 'terrainCircuit')).toBe('Boucle du phare');
    });

    it('lieu local (créé sur ce téléphone) : validé, la date part du lieu ; le circuit reste', async () => {
        state.isAdmin = true;
        const f = publishedCafe(terrain);
        state.loadedFeatures = [f];
        state.customFeatures = [f];
        await RichEditor.openForEdit(ID);
        field('btn-validate-save-rich-poi').click();
        await vi.waitFor(() => expect(closeHwModal).toHaveBeenCalled());
        expect(f.properties.introuvableCarte).toBe(false);
        expect('terrainDate' in f.properties).toBe(false);
        expect(f.properties.terrainCircuitId).toBe('c1');
    });

    it('un lieu caché sans marque (disparu) : ni ligne, ni « Valider »', async () => {
        state.isAdmin = true;
        state.loadedFeatures = [publishedCafe({ introuvableCarte: true })];
        await RichEditor.openForEdit(ID);
        expect(field('rich-poi-terrain-row').hidden).toBe(true);
        expect(field('btn-validate-save-rich-poi').hidden).toBe(true);
    });
});

describe('coordonnées collées', () => {
    const says = () => field('rich-poi-coords-says').textContent;
    beforeEach(async () => {
        state.loadedFeatures = [publishedCafe()];
        await RichEditor.openForEdit(ID);
    });

    it('la position part à « Enregistrer », pas avant', async () => {
        type('rich-poi-coords', '33.8705, 10.85');
        expect(says()).toBe('Le lieu se déplace de 56 m.');
        expect(updatePoiCoordinates).not.toHaveBeenCalled();
        await save();
        expect(updatePoiCoordinates).toHaveBeenCalledWith(ID, 33.8705, 10.85);
    });

    it('champ vidé : retour à la position et au quartier d\'avant', async () => {
        const zone = field('rich-poi-zone').value;
        type('rich-poi-coords', '33.8705, 10.85');
        type('rich-poi-coords', '');
        expect(says()).toBe('');
        expect(field('rich-poi-zone').value).toBe(zone);
        await save();
        expect(updatePoiCoordinates).not.toHaveBeenCalled();
    });

    it('coordonnées refusées : enregistrement arrêté', () => {
        type('rich-poi-coords', '10.85, 33.87');
        expect(says()).toContain('inversées');
        field('btn-save-rich-poi').click();
        expect(closeHwModal).not.toHaveBeenCalled();
    });
});

describe('champ « Nom (AR) » selon le pays', () => {
    const AR = 'Nom du site arabe';
    const hidden = () => field('rich-poi-name-ar-group').hidden;
    afterEach(() => vi.mocked(getActiveDestinationCountry).mockReturnValue('tn'));

    it.each([
        ['tn', {}, false],
        ['be', {}, true],
        ['be', { [AR]: 'مسجد الهداية' }, false],
    ])('%s, fiche %j → masqué : %s', async (country, extra, expected) => {
        vi.mocked(getActiveDestinationCountry).mockReturnValue(country);
        state.loadedFeatures = [publishedCafe(extra)];
        await RichEditor.openForEdit(ID);
        expect(hidden()).toBe(expected);
    });

    it('Belgique : visible pour une mosquée, et suit le changement de catégorie', async () => {
        vi.mocked(getActiveDestinationCountry).mockReturnValue('be');
        state.loadedFeatures = [publishedCafe({ 'Catégorie': 'Mosquée' })];
        await RichEditor.openForEdit(ID);
        expect(hidden()).toBe(false);

        const choose = (value) => {
            field('rich-poi-category').value = value;
            field('rich-poi-category').dispatchEvent(new Event('change', { bubbles: true }));
        };
        choose('Café');
        expect(hidden()).toBe(true);
        choose('Mosquée');
        expect(hidden()).toBe(false);
    });

    it('Belgique : masqué à la création, et enregistrer une fiche ne touche pas au nom arabe', async () => {
        vi.mocked(getActiveDestinationCountry).mockReturnValue('be');
        RichEditor.openForCreate(50.41, 4.44);
        expect(hidden()).toBe(true);

        state.loadedFeatures = [publishedCafe()];
        await RichEditor.openForEdit(ID);
        type('rich-poi-hours', '8h-12h');
        await save();
        expect(state.userData[ID]).toEqual({ Horaires: '8h-12h' });
    });
});
