// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/toast.js', () => ({
    showToast: vi.fn()
}));

import { showToast } from '../src/toast.js';
import { speakText, followPlace } from '../src/tts.js';

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

// ─────────────────────────────────────────────────────────────────────────────
describe('speakText', () => {
    it('speechSynthesis non supporté → toast warning', () => {
        vi.stubGlobal('speechSynthesis', undefined);
        speakText('hello', null);
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Synthèse vocale non supportée'),
            'warning'
        );
    });

    it('text vide → toast info "champ est vide"', () => {
        const synthMock = {
            speaking: false,
            speak: vi.fn(),
            cancel: vi.fn()
        };
        vi.stubGlobal('speechSynthesis', synthMock);
        vi.stubGlobal('SpeechSynthesisUtterance', class {});

        speakText('', null);
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('champ est vide'),
            'info'
        );
        expect(synthMock.speak).not.toHaveBeenCalled();
    });

    it('text whitespace seulement → toast info', () => {
        const synthMock = { speaking: false, speak: vi.fn(), cancel: vi.fn() };
        vi.stubGlobal('speechSynthesis', synthMock);
        vi.stubGlobal('SpeechSynthesisUtterance', class {});

        speakText('   \n  ', null);
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('champ est vide'),
            'info'
        );
        expect(synthMock.speak).not.toHaveBeenCalled();
    });

    it('text valide → speechSynthesis.speak(utterance) appelé', () => {
        const synthMock = { speaking: false, speak: vi.fn(), cancel: vi.fn() };
        const utteranceInstances = [];
        class FakeUtterance {
            constructor(text) {
                this.text = text;
                this.lang = '';
                utteranceInstances.push(this);
            }
        }
        vi.stubGlobal('speechSynthesis', synthMock);
        vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);

        speakText('Bonjour', null);

        expect(synthMock.speak).toHaveBeenCalledTimes(1);
        const utterance = synthMock.speak.mock.calls[0][0];
        expect(utterance.text).toBe('Bonjour');
        expect(utterance.lang).toBe('fr-FR');
    });

    it('déjà speaking → speechSynthesis.cancel() + reset icon (pas de speak)', () => {
        const synthMock = { speaking: true, speak: vi.fn(), cancel: vi.fn() };
        vi.stubGlobal('speechSynthesis', synthMock);
        vi.stubGlobal('SpeechSynthesisUtterance', class {});

        const button = document.createElement('button');
        button.innerHTML = '<svg class="stop-icon"></svg>';

        speakText('texte ignoré', button);

        expect(synthMock.cancel).toHaveBeenCalled();
        expect(synthMock.speak).not.toHaveBeenCalled();
        // L'icône "play" (triangle <polygon>) est restaurée
        expect(button.innerHTML).toContain('polygon');
    });
});

describe('followPlace : la voix suit le lieu', () => {
    let synth;
    const btn = () => document.createElement('button');
    beforeEach(() => {
        synth = { speaking: false, last: null, speak: vi.fn((u) => { synth.speaking = true; synth.last = u; u.onstart?.(); }), cancel: vi.fn(() => { synth.speaking = false; }) };
        vi.stubGlobal('speechSynthesis', synth);
        vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(t) { this.text = t; } });
    });

    it('le même lieu ailleurs : la lecture continue, le nouveau bouton la montre jusqu\'à la fin', () => {
        const a = btn(); const b = btn();
        speakText('Texte', a, 'A');
        followPlace('A', b);
        expect(synth.cancel).not.toHaveBeenCalled();
        expect(b.innerHTML).toContain('<line');
        synth.speaking = false;
        synth.last.onend();
        expect(b.innerHTML).toContain('<path');
    });

    it('un autre lieu, ou plus aucun : la lecture s\'arrête', () => {
        speakText('Texte', btn(), 'A');
        followPlace('B', btn());
        expect(synth.speaking).toBe(false);
        speakText('Texte', btn(), 'A');
        followPlace(null);
        expect(synth.speaking).toBe(false);
    });

    it('la fin tardive d\'une lecture arrêtée ne touche pas la suivante', () => {
        const b = btn();
        speakText('Un', btn(), 'A');
        const first = synth.last;
        followPlace('B', b);
        speakText('Deux', b, 'B');
        first.onend();
        expect(b.innerHTML).toContain('<line');
        followPlace('B', b);
        expect(synth.speaking).toBe(true);
    });
});
