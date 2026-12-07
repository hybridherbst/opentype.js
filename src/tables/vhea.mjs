// The `vhea` table contains information for vertical layout.
// https://learn.microsoft.com/en-us/typography/opentype/spec/vhea

import check from '../check.mjs';
import parse from '../parse.mjs';
import table from '../table.mjs';

/**
 * @typedef {object} VheaTable
 * @property {number} version - Raw Version16Dot16 value: 0x00011000 (1.1) or 0x00010000 (1.0)
 * @property {number} ascender - vertTypoAscender in font design units
 * @property {number} descender - vertTypoDescender in font design units
 * @property {number} lineGap - vertTypoLineGap in font design units
 * @property {number} advanceHeightMax - Maximum advance height in 'vmtx'
 * @property {number} minTopSideBearing - Minimum top side bearing in 'vmtx'
 * @property {number} minBottomSideBearing - Minimum bottom side bearing
 * @property {number} yMaxExtent - Max(tsb + (yMax - yMin))
 * @property {number} caretSlopeRise - Caret slope numerator (0 for a horizontal caret)
 * @property {number} caretSlopeRun - Caret slope denominator (1 for a horizontal caret)
 * @property {number} caretOffset - Slanted highlight shift
 * @property {number} metricDataFormat - 0 for current format
 * @property {number} numOfLongVerMetrics - Number of longVerMetric entries in 'vmtx'
 */

// Parse the vertical header `vhea` table
function parseVheaTable(data, start) {
    const vhea = {};
    const p = new parse.Parser(data, start);
    vhea.version = p.parseULong();
    check.argument(vhea.version === 0x00011000 || vhea.version === 0x00010000, 'Unsupported vhea table version.');
    vhea.ascender = p.parseShort();
    vhea.descender = p.parseShort();
    vhea.lineGap = p.parseShort();
    vhea.advanceHeightMax = p.parseUShort();
    vhea.minTopSideBearing = p.parseShort();
    vhea.minBottomSideBearing = p.parseShort();
    vhea.yMaxExtent = p.parseShort();
    vhea.caretSlopeRise = p.parseShort();
    vhea.caretSlopeRun = p.parseShort();
    vhea.caretOffset = p.parseShort();
    p.relativeOffset += 8;
    vhea.metricDataFormat = p.parseShort();
    vhea.numOfLongVerMetrics = p.parseUShort();
    return vhea;
}

function makeVheaTable(options) {
    return new table.Table('vhea', [
        {name: 'version', type: 'ULONG', value: 0x00011000},
        {name: 'ascender', type: 'FWORD', value: 0},
        {name: 'descender', type: 'FWORD', value: 0},
        {name: 'lineGap', type: 'FWORD', value: 0},
        {name: 'advanceHeightMax', type: 'UFWORD', value: 0},
        {name: 'minTopSideBearing', type: 'FWORD', value: 0},
        {name: 'minBottomSideBearing', type: 'FWORD', value: 0},
        {name: 'yMaxExtent', type: 'FWORD', value: 0},
        {name: 'caretSlopeRise', type: 'SHORT', value: 0},
        {name: 'caretSlopeRun', type: 'SHORT', value: 1},
        {name: 'caretOffset', type: 'SHORT', value: 0},
        {name: 'reserved1', type: 'SHORT', value: 0},
        {name: 'reserved2', type: 'SHORT', value: 0},
        {name: 'reserved3', type: 'SHORT', value: 0},
        {name: 'reserved4', type: 'SHORT', value: 0},
        {name: 'metricDataFormat', type: 'SHORT', value: 0},
        {name: 'numOfLongVerMetrics', type: 'USHORT', value: 0}
    ], options);
}

export default { parse: parseVheaTable, make: makeVheaTable };
