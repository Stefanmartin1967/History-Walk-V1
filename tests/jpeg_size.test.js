// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { jpegSize, ogImageSizeTags } from '../scripts/jpeg-size.mjs';

const PUBLIC = resolve(__dirname, '../public');

describe('taille des images pour Facebook', () => {
    it('lit une photo publiée', () => {
        const tags = ogImageSizeTags('photos/poi_HW-01K77WPE6BE6FFWWHJH6DSSZQ6_1780563652127.jpg', PUBLIC);
        expect(tags).toContain('og:image:width" content="1600"');
        expect(tags).toContain('og:image:height" content="1200"');
    });
    it("sans photo : l'image générale ; photo d'un dépôt ou absente : rien", () => {
        expect(ogImageSizeTags(undefined, PUBLIC)).toContain('content="630"');
        expect(ogImageSizeTags('https://x.github.io/photos/a.jpg', PUBLIC)).toBe('');
        expect(ogImageSizeTags('photos/absente.jpg', PUBLIC)).toBe('');
    });
    it('pas un JPEG, ou coupé : null', () => {
        expect(jpegSize(Buffer.from('PNG....'))).toBeNull();
        expect(jpegSize(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]))).toBeNull();
    });
});
