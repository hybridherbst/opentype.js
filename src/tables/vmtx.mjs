// The `vmtx` table contains the vertical metrics for all glyphs.
// https://learn.microsoft.com/en-us/typography/opentype/spec/vmtx

import check from '../check.mjs';
import parse from '../parse.mjs';
import table from '../table.mjs';

/**
 * @typedef {object} VmtxMetric
 * @property {number} advanceHeight
 * @property {number} topSideBearing
 */

/**
 * @typedef {object} VmtxTable
 * @property {VmtxMetric[]} metrics - One entry per glyph, indexed by glyph index
 */

// Parse the `vmtx` table. Glyphs past numOfLongVerMetrics share the last advanceHeight.
function parseVmtxTable(data, start, numOfLongVerMetrics, numGlyphs) {
    const p = new parse.Parser(data, start);
    const metrics = [];
    let advanceHeight = 0;
    for (let i = 0; i < numGlyphs; i += 1) {
        if (i < numOfLongVerMetrics) {
            advanceHeight = p.parseUShort();
        }
        metrics.push({ advanceHeight, topSideBearing: p.parseShort() });
    }
    return { metrics };
}

/**
 * Builds the `vmtx` table for `numGlyphs` glyphs. If `vmtx.metrics` is shorter, the last
 * metric is repeated; if it is empty, an error is thrown. Extra entries are dropped.
 * The trailing run of equal advance heights is stored as bare top side bearings.
 * @param {VmtxTable} vmtx
 * @param {number} numGlyphs
 * @return {{table: import('../table.mjs').Table, numOfLongVerMetrics: number, metrics: VmtxMetric[]}}
 */
function makeVmtxTable(vmtx, numGlyphs) {
    const source = vmtx && vmtx.metrics;
    check.argument(Array.isArray(source) && source.length > 0, 'vmtx.metrics must be a non-empty array.');
    const metrics = [];
    for (let i = 0; i < numGlyphs; i += 1) {
        const m = /** @type {Partial<VmtxMetric>} */ (source[Math.min(i, source.length - 1)] || {});
        metrics.push({
            advanceHeight: Math.round(m.advanceHeight || 0),
            topSideBearing: Math.round(m.topSideBearing || 0)
        });
    }
    let numOfLongVerMetrics = Math.max(1, numGlyphs);
    while (numOfLongVerMetrics > 1 &&
        metrics[numOfLongVerMetrics - 2].advanceHeight === metrics[numOfLongVerMetrics - 1].advanceHeight) {
        numOfLongVerMetrics -= 1;
    }
    const t = new table.Table('vmtx', []);
    for (let i = 0; i < metrics.length; i += 1) {
        if (i < numOfLongVerMetrics) {
            t.fields.push({name: 'advanceHeight_' + i, type: 'USHORT', value: metrics[i].advanceHeight});
        }
        t.fields.push({name: 'topSideBearing_' + i, type: 'SHORT', value: metrics[i].topSideBearing});
    }
    return { table: t, numOfLongVerMetrics: numGlyphs ? numOfLongVerMetrics : 0, metrics };
}

export default { parse: parseVmtxTable, make: makeVmtxTable };
