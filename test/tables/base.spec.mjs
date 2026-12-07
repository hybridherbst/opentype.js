import assert from 'assert';
import base from '../../src/tables/base.mjs';
import { encode } from '../../src/types.mjs';

function roundtrip(t) {
    const bytes = encode.TABLE(base.make(t));
    return { bytes, parsed: base.parse(new DataView(new Uint8Array(bytes).buffer), 0) };
}

describe('tables/base.mjs', function() {
    const horizAxis = {
        baseTags: ['icfb', 'icft', 'ideo', 'romn'],
        scripts: {
            DFLT: { defaultBaseline: 'ideo', coords: { icfb: -73, icft: 833, ideo: -120, romn: 0 } },
            latn: { defaultBaseline: 'romn', coords: { icfb: -73, icft: 833, ideo: -120, romn: 0 } },
        },
    };

    it('roundtrips a horizontal axis', function() {
        const { parsed } = roundtrip({ horizAxis });
        assert.deepEqual(parsed, { horizAxis });
    });

    it('roundtrips both axes, sorting tags and scripts and rounding coordinates', function() {
        const { parsed } = roundtrip({
            horizAxis: {
                baseTags: ['romn', 'ideo'],
                scripts: { latn: { defaultBaseline: 'romn', coords: { ideo: -120.4, romn: 0 } }, DFLT: { defaultBaseline: 'ideo', coords: { ideo: -120, romn: 0 } } },
            },
            vertAxis: { baseTags: ['ideo'], scripts: { hani: { defaultBaseline: 'ideo', coords: { ideo: 0 } } } },
        });
        assert.deepEqual(parsed.horizAxis.baseTags, ['ideo', 'romn']);
        assert.deepEqual(Object.keys(parsed.horizAxis.scripts), ['DFLT', 'latn']);
        assert.equal(parsed.horizAxis.scripts.latn.coords.ideo, -120);
        assert.deepEqual(parsed.vertAxis, { baseTags: ['ideo'], scripts: { hani: { defaultBaseline: 'ideo', coords: { ideo: 0 } } } });
    });

    it('writes version 1.0 and omits missing axes', function() {
        const { bytes, parsed } = roundtrip({ vertAxis: { baseTags: [], scripts: {} } });
        assert.deepEqual(bytes.slice(0, 6), [0, 1, 0, 0, 0, 0]);
        assert.equal(parsed.horizAxis, undefined);
        assert.deepEqual(parsed.vertAxis, { baseTags: [], scripts: {} });
    });

    it('parses scripts with no BaseValues and ignores MinMax data', function() {
        const hand = [
            0, 1, 0, 0, 0, 8, 0, 0,
            0, 4, 0, 10,                         // axis @8: tagList @12, scriptList @18
            0, 1, 0x72, 0x6F, 0x6D, 0x6E,        // tagList @12 (6 bytes)
            0, 1, 0x6C, 0x61, 0x74, 0x6E, 0, 8,  // scriptList @18: one script at +8 -> 26
            0, 0, 0, 6, 0, 0,                    // BaseScript @26: no values, defaultMinMax @6, 0 langsys
            0, 0, 0, 0, 0, 0,                    // MinMax stub
        ];
        const parsed = base.parse(new DataView(new Uint8Array(hand).buffer), 0);
        assert.deepEqual(parsed.horizAxis, { baseTags: ['romn'], scripts: { latn: {} } });
    });

    it('rejects a defaultBaseline outside baseTags', function() {
        assert.throws(() => base.make({ horizAxis: { baseTags: ['romn'], scripts: { latn: { defaultBaseline: 'ideo', coords: {} } } } }));
    });
});
