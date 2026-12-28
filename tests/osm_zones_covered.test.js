import { describe, it, expect } from 'vitest';
import { coveredZoneIds } from '../src/osm-zones.js';

describe('coveredZoneIds', () => {
    it('les zones ET les communes qu\'elles découpent (`parent_osm_id`)', () => {
        const z = (id, extra = {}) => ({ type: 'Feature', properties: { osm_id: id, ...extra } });
        const fc = { type: 'FeatureCollection', features: [z(91, { parent_osm_id: 8 }), z(9)] };
        expect([...coveredZoneIds(fc)].sort((a, b) => a - b)).toEqual([8, 9, 91]);
    });
});
