import assert from 'assert';
import { unhex } from '../testutil.mjs';
import vhea from '../../src/tables/vhea.mjs';
import { encode } from '../../src/types.mjs';

describe('tables/vhea.mjs', function() {
    const data =
        '00 01 10 00 03 E8 FC 18 00 00 04 00 00 00 FF 38 00 C8 00 00 00 01 00 00 ' +
        '00 00 00 00 00 00 00 00 00 00 00 05';
    const expected = {
        version: 0x00011000, ascender: 1000, descender: -1000, lineGap: 0,
        advanceHeightMax: 1024, minTopSideBearing: 0, minBottomSideBearing: -200,
        yMaxExtent: 200, caretSlopeRise: 0, caretSlopeRun: 1, caretOffset: 0,
        metricDataFormat: 0, numOfLongVerMetrics: 5
    };

    it('parses a vhea table', function() {
        assert.deepEqual(vhea.parse(unhex(data), 0), expected);
    });

    it('roundtrips through make', function() {
        const bytes = encode.TABLE(vhea.make(expected));
        assert.equal(bytes.length, 36);
        const view = new DataView(new Uint8Array(bytes).buffer);
        assert.deepEqual(vhea.parse(view, 0), expected);
    });

    it('defaults to version 1.1 and a horizontal caret', function() {
        const bytes = encode.TABLE(vhea.make({}));
        const parsed = vhea.parse(new DataView(new Uint8Array(bytes).buffer), 0);
        assert.equal(parsed.version, 0x00011000);
        assert.equal(parsed.caretSlopeRise, 0);
        assert.equal(parsed.caretSlopeRun, 1);
    });
});
