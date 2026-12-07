import assert from 'assert';
import { unhex } from '../testutil.mjs';
import vmtx from '../../src/tables/vmtx.mjs';
import { encode } from '../../src/types.mjs';

describe('tables/vmtx.mjs', function() {
    it('parses long metrics and shared trailing advance heights', function() {
        // 3 long metrics, 4 glyphs: glyph 3 reuses the last advance height
        const t = vmtx.parse(unhex('03E80010 03E8FFF0 02000005 0001'.split(' ').join('')), 0, 3, 4);
        assert.deepEqual(t.metrics, [
            { advanceHeight: 1000, topSideBearing: 16 },
            { advanceHeight: 1000, topSideBearing: -16 },
            { advanceHeight: 512, topSideBearing: 5 },
            { advanceHeight: 512, topSideBearing: 1 },
        ]);
    });

    it('roundtrips and compresses the trailing run of equal advance heights', function() {
        const metrics = [
            { advanceHeight: 1000, topSideBearing: 10 },
            { advanceHeight: 800, topSideBearing: -20 },
            { advanceHeight: 1000, topSideBearing: 30 },
            { advanceHeight: 1000, topSideBearing: 40 },
        ];
        const built = vmtx.make({ metrics }, 4);
        assert.equal(built.numOfLongVerMetrics, 3);
        const bytes = encode.TABLE(built.table);
        assert.equal(bytes.length, 3 * 4 + 2);
        const parsed = vmtx.parse(new DataView(new Uint8Array(bytes).buffer), 0, 3, 4);
        assert.deepEqual(parsed, { metrics });
    });

    it('pads with the last metric, drops extras and rejects empty metrics', function() {
        const padded = vmtx.make({ metrics: [{ advanceHeight: 500, topSideBearing: 7 }] }, 3);
        assert.equal(padded.numOfLongVerMetrics, 1);
        assert.deepEqual(padded.metrics.length, 3);
        assert.equal(padded.metrics[2].topSideBearing, 7);
        assert.equal(vmtx.make({ metrics: [{ advanceHeight: 1 }, { advanceHeight: 2 }, { advanceHeight: 3 }] }, 2).metrics.length, 2);
        assert.throws(() => vmtx.make({ metrics: [] }, 2));
    });
});
