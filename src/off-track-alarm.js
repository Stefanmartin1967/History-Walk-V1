// L'alarme hors du tracé, pendant le suivi : un son fort et une vibration
// quand « Hors du tracé » apparaît, puis un rappel tant qu'on reste dehors.
// Décidé par Stefan le 18/12/2026, après l'essai de la Belle-Motte : « La
// vibration me semble léger, Wikiloc fait un son assez strident, ça m'a déjà
// évité pas mal de fois de quitter un circuit » ; puis « Un rappel ».
//
// Heripia est une page web : l'alarme ne sonne que l'écran allumé, Heripia
// devant (le suivi garde l'écran allumé). Le son suit le volume multimédia du
// téléphone ; sur iPhone, pas de vibration, et le mode silencieux coupe le son.
//
// Le retour sur le tracé (20/12/2026, après l'essai de Monceau) : trois notes
// qui montent et une vibration brève, choisies par Stefan (« B, trois notes »).
// Seulement si l'alarme a sonné pendant cet écart, et pas si le son a été
// coupé : un détour voulu, on sait quand on le termine.

/** Le rappel, tant qu'on reste hors du tracé. */
export const ALARM_EVERY_MS = 30000;
/** Pas de nouvelle alarme en ressortant du tracé moins de 10 s après la dernière
 *  (la position qui hésite au bord des 50 m). */
export const ALARM_MIN_GAP_MS = 10000;

const VIBRATION = [400, 150, 400, 150, 400];
const BACK_VIBRATION = [120];

/**
 * Le rythme de l'alarme : quand sonner, sans le son lui-même.
 * @param {object} o
 * @param {() => void} o.ring sonne (le son et la vibration)
 * @param {() => void} [o.back] le retour sur le tracé, après une alarme
 * @param {() => number} [o.now]
 * @returns {{set: (off: boolean) => void, mute: () => void, stop: () => void, readonly muted: boolean}}
 */
export function createOffTrackAlarm({ ring, back = () => {}, now = () => Date.now() }) {
    let off = false;
    let muted = false;
    let rang = false; // l'alarme a sonné pendant cet écart
    let last = -Infinity;
    let timer = null;
    const fire = () => { last = now(); rang = true; ring(); };
    /** Sans le son du retour : la fin du suivi, la position perdue. */
    function stop() {
        clearInterval(timer);
        timer = null;
        off = false;
        muted = false;
        rang = false;
    }
    return {
        get muted() { return muted; },
        /** @param {boolean} isOff hors du tracé (pas pendant le guidage vers le départ) */
        set(isOff) {
            if (isOff === off) return;
            if (!isOff) {
                const chime = rang && !muted;
                stop();
                if (chime) back();
                return;
            }
            off = true;
            if (now() - last >= ALARM_MIN_GAP_MS) fire();
            timer = setInterval(() => { if (!muted) fire(); }, ALARM_EVERY_MS);
        },
        /** Le son coupé jusqu'au retour sur le tracé (un détour voulu). */
        mute() { if (off) muted = true; },
        stop,
    };
}

// ─── Le son ──────────────────────────────────────────────────────────────────

let ctx = null;

/**
 * À appeler dans le geste qui lance le suivi : un navigateur ne laisse sonner
 * une page qu'après un geste (sur iPhone, le son doit commencer dans ce geste).
 */
export function unlockAlarmSound() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
        if (!ctx) ctx = new AC();
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
        // Un son muet, commencé dans le geste.
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, 22050);
        src.connect(ctx.destination);
        src.start(0);
    } catch { /* pas de son : la vibration reste */ }
}

/** Trois bips aigus, deux fois, et la vibration. */
export function playAlarm() {
    try { navigator.vibrate?.(VIBRATION); } catch { /* refusée */ }
    if (!ctx) return;
    try {
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
        const t0 = ctx.currentTime + 0.05;
        const out = ctx.createGain();
        out.gain.value = 0.5;
        out.connect(ctx.destination);
        for (let i = 0; i < 6; i++) {
            const t = t0 + i * 0.25 + (i >= 3 ? 0.3 : 0);
            const osc = ctx.createOscillator();
            const env = ctx.createGain();
            osc.type = 'square';
            osc.frequency.value = i % 2 ? 2600 : 2000;
            // Montée et descente brèves : pas de claquement.
            env.gain.setValueAtTime(0, t);
            env.gain.linearRampToValueAtTime(1, t + 0.01);
            env.gain.setValueAtTime(1, t + 0.17);
            env.gain.linearRampToValueAtTime(0, t + 0.18);
            osc.connect(env);
            env.connect(out);
            osc.start(t);
            osc.stop(t + 0.2);
        }
    } catch { /* pas de son : la vibration a eu lieu */ }
}

/** De retour sur le tracé : trois notes douces qui montent (do, mi, sol), et
 *  une vibration brève. L'inverse de l'alarme : rond, court, une seule fois. */
export function playBackOnTrack() {
    try { navigator.vibrate?.(BACK_VIBRATION); } catch { /* refusée */ }
    if (!ctx) return;
    try {
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
        const t0 = ctx.currentTime + 0.05;
        const out = ctx.createGain();
        out.gain.value = 0.9;
        out.connect(ctx.destination);
        [1046.5, 1318.5, 1568].forEach((freq, i) => {
            const t = t0 + i * 0.16;
            const len = i === 2 ? 0.7 : 0.35;
            const osc = ctx.createOscillator();
            const env = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freq;
            env.gain.setValueAtTime(0, t);
            env.gain.linearRampToValueAtTime(1, t + 0.012);
            env.gain.setValueAtTime(1, t + len * 0.35);
            env.gain.exponentialRampToValueAtTime(0.001, t + len);
            osc.connect(env);
            env.connect(out);
            osc.start(t);
            osc.stop(t + len + 0.05);
        });
    } catch { /* pas de son : la vibration a eu lieu */ }
}
