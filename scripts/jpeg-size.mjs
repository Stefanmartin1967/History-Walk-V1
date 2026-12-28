// jpeg-size.mjs — largeur et hauteur d'un JPEG, lues dans son en-tête.
//
// Pour les balises og:image:width / og:image:height des pages de lieux et de
// circuits : sans elles, Facebook va chercher l'image après coup, et un premier
// partage publié tout de suite sort sans photo (vu par Stefan le 27/12/2026).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** @returns {{width: number, height: number} | null} null si ce n'est pas un JPEG lisible */
export function jpegSize(buf) {
    if (buf.length < 4 || buf.readUInt16BE(0) !== 0xFFD8) return null;
    let i = 2;
    while (i + 9 <= buf.length) {
        if (buf[i] !== 0xFF) return null;
        const marker = buf[i + 1];
        if (marker === 0xFF) { i += 1; continue; }
        // SOF0 à SOF15, sauf DHT (C4), JPG (C8) et DAC (CC)
        if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
            return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
}

/**
 * Les deux balises pour l'image d'une page, ou rien si sa taille n'est pas
 * lisible ici (photo d'un dépôt de photos).
 * @param {string | undefined} photo chemin dans public/, adresse complète, ou
 *   rien : l'image générale og-image.png
 * @param {string} publicDir
 */
export function ogImageSizeTags(photo, publicDir) {
    let size = photo ? null : { width: 1200, height: 630 };
    if (photo && !/^https:/i.test(photo)) {
        try { size = jpegSize(readFileSync(join(publicDir, photo))); } catch { /* absente */ }
    }
    return size
        ? `  <meta property="og:image:width" content="${size.width}">\n  <meta property="og:image:height" content="${size.height}">\n`
        : '';
}
