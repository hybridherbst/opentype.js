// The `BASE` table provides baseline data for glyph alignment across scripts.
// https://learn.microsoft.com/en-us/typography/opentype/spec/base
// Parsed: BaseTagList, BaseScriptList, BaseValues, BaseCoord (coordinate only).
// Not modelled (skipped on parse, omitted on write): MinMax / BaseLangSys records,
// item variation store, device tables.

import check from '../check.mjs';
import parse from '../parse.mjs';
import table from '../table.mjs';

/**
 * @typedef {object} BaseScript
 * @property {string} [defaultBaseline] - Tag of the default baseline (one of the axis baseTags)
 * @property {Record<string, number>} [coords] - Coordinate per baseline tag (font design units)
 */

/**
 * @typedef {object} BaseAxis
 * @property {string[]} baseTags - Sorted baseline tags
 * @property {Record<string, BaseScript>} scripts - Keyed by script tag
 */

/**
 * @typedef {object} BaseTable
 * @property {BaseAxis} [horizAxis]
 * @property {BaseAxis} [vertAxis]
 */

function parseAxis(data, start) {
    const p = new parse.Parser(data, start);
    const tagListOffset = p.parseOffset16();
    const scriptListOffset = p.parseOffset16();
    const baseTags = [];
    if (tagListOffset) {
        const tp = new parse.Parser(data, start + tagListOffset);
        const count = tp.parseUShort();
        for (let i = 0; i < count; i++) baseTags.push(tp.parseTag());
    }
    const scripts = {};
    if (scriptListOffset) {
        const listStart = start + scriptListOffset;
        const sp = new parse.Parser(data, listStart);
        const count = sp.parseUShort();
        for (let i = 0; i < count; i++) {
            const tag = sp.parseTag();
            const scriptStart = listStart + sp.parseOffset16();
            const script = {};
            const baseValuesOffset = new parse.Parser(data, scriptStart).parseOffset16();
            if (baseValuesOffset) {
                const valuesStart = scriptStart + baseValuesOffset;
                const vp = new parse.Parser(data, valuesStart);
                const defaultIndex = vp.parseUShort();
                const coordCount = vp.parseUShort();
                script.defaultBaseline = baseTags[defaultIndex];
                script.coords = {};
                for (let j = 0; j < coordCount; j++) {
                    const coordStart = valuesStart + vp.parseOffset16();
                    const cp = new parse.Parser(data, coordStart);
                    cp.parseUShort(); // BaseCoord format 1, 2 or 3; coordinate comes first in all
                    const coordinate = cp.parseShort();
                    if (baseTags[j] !== undefined) script.coords[baseTags[j]] = coordinate;
                }
            }
            scripts[tag] = script;
        }
    }
    return { baseTags, scripts };
}

function parseBaseTable(data, start) {
    const p = new parse.Parser(data, start);
    const major = p.parseUShort();
    const minor = p.parseUShort();
    check.argument(major === 1 && minor <= 1, 'Unsupported BASE table version.');
    const horizOffset = p.parseOffset16();
    const vertOffset = p.parseOffset16();
    const base = {};
    if (horizOffset) base.horizAxis = parseAxis(data, start + horizOffset);
    if (vertOffset) base.vertAxis = parseAxis(data, start + vertOffset);
    return base;
}

function u16(n) {
    check.argument(n >= 0 && n <= 0xFFFF, 'BASE offset or count out of range.');
    return [n >> 8, n & 0xFF];
}

function tagBytes(tag) {
    check.argument(typeof tag === 'string' && tag.length === 4, 'BASE tags must be 4 characters.');
    return [0, 1, 2, 3].map(i => tag.charCodeAt(i) & 0xFF);
}

function makeAxis(axis) {
    const tags = Array.from(new Set(axis.baseTags || [])).sort();
    const tagList = [...u16(tags.length)];
    for (const t of tags) tagList.push(...tagBytes(t));

    const scriptTags = Object.keys(axis.scripts || {}).sort();
    // Each script table is self-contained; offsets in BaseScriptList are from its start.
    const scriptTables = scriptTags.map(tag => {
        const script = axis.scripts[tag] || {};
        if (!script.coords) return [...u16(0), ...u16(0), ...u16(0)];
        let defaultIndex = tags.indexOf(script.defaultBaseline);
        if (defaultIndex < 0) {
            check.argument(script.defaultBaseline === undefined, 'BASE defaultBaseline "' + script.defaultBaseline + '" is not in baseTags.');
            defaultIndex = 0;
        }
        const coordBytes = tags.map(t => {
            const v = Math.round(script.coords[t] || 0);
            check.argument(v >= -32768 && v <= 32767, 'BASE coordinate out of int16 range.');
            return [0, 1, v >> 8 & 0xFF, v & 0xFF];
        });
        const values = [...u16(defaultIndex), ...u16(tags.length)];
        let off = 4 + 2 * tags.length;
        for (const c of coordBytes) { values.push(...u16(off)); off += c.length; }
        for (const c of coordBytes) values.push(...c);
        // BaseScript: baseValuesOffset=6, defaultMinMaxOffset=0, baseLangSysCount=0
        return [...u16(6), ...u16(0), ...u16(0), ...values];
    });
    const scriptList = [...u16(scriptTags.length)];
    let off = 2 + 6 * scriptTags.length;
    for (let i = 0; i < scriptTags.length; i++) {
        scriptList.push(...tagBytes(scriptTags[i]), ...u16(off));
        off += scriptTables[i].length;
    }
    for (const s of scriptTables) scriptList.push(...s);

    return [...u16(4), ...u16(4 + tagList.length), ...tagList, ...scriptList];
}

/**
 * Builds the `BASE` table (version 1.0). Coordinates are rounded to int16, missing
 * coordinates are written as 0, tags and scripts are sorted, and MinMax data is omitted.
 * @param {BaseTable} base
 */
function makeBaseTable(base) {
    const horiz = base && base.horizAxis ? makeAxis(base.horizAxis) : null;
    const vert = base && base.vertAxis ? makeAxis(base.vertAxis) : null;
    const horizOffset = horiz ? 8 : 0;
    const vertOffset = vert ? 8 + (horiz ? horiz.length : 0) : 0;
    const bytes = [...u16(1), ...u16(0), ...u16(horizOffset), ...u16(vertOffset), ...(horiz || []), ...(vert || [])];
    return new table.Table('BASE', [{ name: 'data', type: 'LITERAL', value: bytes }]);
}

export default { parse: parseBaseTable, make: makeBaseTable };
