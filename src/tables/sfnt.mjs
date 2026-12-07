// The `sfnt` wrapper provides organization for the tables in the font.
// It is the top-level data structure in a font.
// https://www.microsoft.com/typography/OTSPEC/otff.htm
// Recommendations for creating OpenType Fonts:
// http://www.microsoft.com/typography/otspec140/recom.htm

import check from '../check.mjs';
import table from '../table.mjs';

import cmap from './cmap.mjs';
import cff from './cff.mjs';
import head from './head.mjs';
import hhea from './hhea.mjs';
import hmtx from './hmtx.mjs';
// ltag is not imported - it's an Apple AAT table not part of OpenType spec
import maxp, { hintingLimits } from './maxp.mjs';
import _name from './name.mjs';
import os2 from './os2.mjs';
import post from './post.mjs';
import gdef from './gdef.mjs';
import gsub from './gsub.mjs';
import gpos from './gpos.mjs';
import meta from './meta.mjs';
import colr from './colr.mjs';
import cpal from './cpal.mjs';
import cvt from './cvt.mjs';
import fpgm from './fpgm.mjs';
import prep from './prep.mjs';
import fvar from './fvar.mjs';
import stat from './stat.mjs';
import avar from './avar.mjs';
import cvar from './cvar.mjs';
import gvar from './gvar.mjs';
import hvar from './hvar.mjs';
import mvar from './mvar.mjs';
import gasp from './gasp.mjs';
import base from './base.mjs';
import vhea from './vhea.mjs';
import vmtx from './vmtx.mjs';
import kern from './kern.mjs';
import svg from './svg.mjs';
import glyf, { pathToPoints } from './glyf.mjs';
import loca from './loca.mjs';
import { optimizeItemVariationStore, remapVariationIndexes } from '../item-variation-store.mjs';

function log2(v) {
    return Math.log(v) / Math.log(2) | 0;
}

function computeCheckSum(bytes) {
    while (bytes.length % 4 !== 0) {
        bytes.push(0);
    }

    let sum = 0;
    for (let i = 0; i < bytes.length; i += 4) {
        sum += (bytes[i] << 24) +
            (bytes[i + 1] << 16) +
            (bytes[i + 2] << 8) +
            (bytes[i + 3]);
    }

    sum %= Math.pow(2, 32);
    return sum;
}

function perfNow() {
    return (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();
}

function recordTiming(timingSink, key, startedAt) {
    if (!timingSink) return;
    timingSink[key] = perfNow() - startedAt;
}

function timeStep(timingSink, key, fn) {
    if (!timingSink) {
        return fn();
    }
    const startedAt = perfNow();
    const result = fn();
    recordTiming(timingSink, key, startedAt);
    return result;
}

function makeTableRecord(tag, checkSum, offset, length) {
    return new table.Record('Table Record', [
        {name: 'tag', type: 'TAG', value: tag !== undefined ? tag : ''},
        {name: 'checkSum', type: 'ULONG', value: checkSum !== undefined ? checkSum : 0},
        {name: 'offset', type: 'ULONG', value: offset !== undefined ? offset : 0},
        {name: 'length', type: 'ULONG', value: length !== undefined ? length : 0}
    ]);
}

function makeSfntTable(tables) {
    // Determine signature based on outline format
    // 'OTTO' = CFF outlines, 0x00010000 = TrueType outlines
    const hasGlyf = tables.some(t => t.tableName === 'glyf');
    const version = hasGlyf ? '\x00\x01\x00\x00' : 'OTTO';
    
    const sfnt = new table.Table('sfnt', [
        {name: 'version', type: 'TAG', value: version},
        {name: 'numTables', type: 'USHORT', value: 0},
        {name: 'searchRange', type: 'USHORT', value: 0},
        {name: 'entrySelector', type: 'USHORT', value: 0},
        {name: 'rangeShift', type: 'USHORT', value: 0}
    ]);
    const sfntRec = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (sfnt));
    sfntRec.tables = tables;
    const numTables = tables.length;
    sfntRec.numTables = numTables;
    const highestPowerOf2 = Math.pow(2, log2(numTables));
    const searchRange = 16 * highestPowerOf2;
    sfntRec.searchRange = searchRange;
    sfntRec.entrySelector = log2(highestPowerOf2);
    sfntRec.rangeShift = numTables * 16 - searchRange;

    const recordFields = [];
    const tableFields = [];

    let offset = sfnt.sizeOf() + (makeTableRecord().sizeOf() * numTables);
    while (offset % 4 !== 0) {
        offset += 1;
        tableFields.push({name: 'padding', type: 'BYTE', value: 0});
    }

    for (let i = 0; i < tables.length; i += 1) {
        const t = tables[i];
        check.argument(t.tableName.length === 4, 'Table name' + t.tableName + ' is invalid.');
        const tableBytes = t.encode();
        const tableLength = tableBytes.length;
        const tableRecord = makeTableRecord(t.tableName, computeCheckSum(tableBytes), offset, tableLength);
        const tableRecordRec = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (tableRecord));
        recordFields.push({name: String(tableRecordRec.tag) + ' Table Record', type: 'RECORD', value: tableRecord});
        tableFields.push({name: t.tableName + ' table', type: 'RECORD', value: t});
        offset += tableLength;
        check.argument(!isNaN(offset), 'Something went wrong calculating the offset.');
        while (offset % 4 !== 0) {
            offset += 1;
            tableFields.push({name: 'padding', type: 'BYTE', value: 0});
        }
    }

    // Table records need to be sorted alphabetically.
    recordFields.sort(function(r1, r2) {
        const tag1 = /** @type {{ tag: string }} */ (/** @type {unknown} */ (r1.value)).tag;
        const tag2 = /** @type {{ tag: string }} */ (/** @type {unknown} */ (r2.value)).tag;
        if (tag1 > tag2) {
            return 1;
        } else {
            return -1;
        }
    });

    sfnt.fields = sfnt.fields.concat(recordFields);
    sfnt.fields = sfnt.fields.concat(tableFields);
    return sfnt;
}

// Get the metrics for a character. If the string has more than one character
// this function returns metrics for the first available character.
// You can provide optional fallback metrics if no characters are available.
function metricsForChar(font, chars, notFoundMetrics) {
    for (let i = 0; i < chars.length; i += 1) {
        const glyphIndex = font.charToGlyphIndex(chars[i]);
        if (glyphIndex > 0) {
            const glyph = font.glyphs.get(glyphIndex);
            return glyph.getMetrics();
        }
    }

    return notFoundMetrics;
}

function average(vs) {
    let sum = 0;
    for (let i = 0; i < vs.length; i += 1) {
        sum += vs[i];
    }

    return sum / vs.length;
}

/**
 * Compute maxp table values from glyphs for TrueType fonts.
 * These values are required for proper font validation on macOS.
 * @param {import('../glyphset.mjs').GlyphSet} glyphs - The font's glyph set
 * @returns {{ maxPoints: number, maxContours: number, maxCompositePoints: number, maxCompositeContours: number, maxComponentElements: number, maxComponentDepth: number }} maxp values
 */
function computeMaxpValues(glyphs) {
    let maxPoints = 0;
    let maxContours = 0;
    let maxCompositePoints = 0;
    let maxCompositeContours = 0;
    let maxComponentElements = 0;
    let maxComponentDepth = 0;

    /** @param {number} index */
    const glyphAt = (index) => /** @type {(import('../glyph.mjs').Glyph & { components?: Array<{glyphIndex: number, dx: number, dy: number}> }) | undefined} */ (glyphs.get(index));

    /**
     * Points and contours a simple glyph encodes (TrueType points, or the path
     * converted exactly as glyf.make() writes it).
     * @param {import('../glyph.mjs').Glyph} glyphObj
     */
    const simpleCounts = (glyphObj) => {
        if (glyphObj.points && glyphObj.points.length > 0) {
            let contours = 0;
            for (const point of glyphObj.points) if (point.lastPointOfContour) contours++;
            return { points: glyphObj.points.length, contours };
        }
        if (glyphObj.path && glyphObj.path.commands && glyphObj.path.commands.length > 0) {
            try {
                const result = pathToPoints(glyphObj.path);
                return { points: result.points.length, contours: result.contourEnds.length };
            } catch {
                return { points: 0, contours: 0 };
            }
        }
        return { points: 0, contours: 0 };
    };

    // Composite totals are the flattened simple outlines of every component, and
    // depth counts nesting (1 when all components are simple), per the maxp spec.
    /** @type {Map<number, { points: number, contours: number, depth: number }>} */
    const totals = new Map();
    /** @type {Set<number>} */
    const visiting = new Set();
    /** @param {number} index @returns {{ points: number, contours: number, depth: number }} */
    const flattened = (index) => {
        const cached = totals.get(index);
        if (cached) return cached;
        const glyphObj = glyphAt(index);
        if (!glyphObj || visiting.has(index)) return { points: 0, contours: 0, depth: 0 };
        let result;
        if (glyphObj.components && glyphObj.components.length > 0) {
            visiting.add(index);
            result = { points: 0, contours: 0, depth: 0 };
            for (const component of glyphObj.components) {
                const child = flattened(component.glyphIndex);
                result.points += child.points;
                result.contours += child.contours;
                result.depth = Math.max(result.depth, child.depth + 1);
            }
            visiting.delete(index);
        } else {
            result = { ...simpleCounts(glyphObj), depth: 0 };
        }
        totals.set(index, result);
        return result;
    };

    for (let i = 0; i < glyphs.length; i++) {
        const glyphObj = glyphAt(i);
        if (!glyphObj) continue;
        if (glyphObj.components && glyphObj.components.length > 0) {
            const total = flattened(i);
            maxCompositePoints = Math.max(maxCompositePoints, total.points);
            maxCompositeContours = Math.max(maxCompositeContours, total.contours);
            maxComponentElements = Math.max(maxComponentElements, glyphObj.components.length);
            maxComponentDepth = Math.max(maxComponentDepth, total.depth);
        } else {
            const counts = simpleCounts(glyphObj);
            maxPoints = Math.max(maxPoints, counts.points);
            maxContours = Math.max(maxContours, counts.contours);
        }
    }

    return {
        maxPoints,
        maxContours,
        maxCompositePoints,
        maxCompositeContours,
        maxComponentElements,
        maxComponentDepth
    };
}

// Convert the font object to a SFNT data structure.
// This structure contains all the necessary tables and metadata to create a binary OTF file.
function fontToSfntTable(font, options = {}) {
    const timingSink = options && typeof options.timingSink === 'object' ? options.timingSink : null;
    const totalStartedAt = perfNow();
    const xMins = [];
    const yMins = [];
    const xMaxs = [];
    const yMaxs = [];
    const advanceWidths = [];
    const leftSideBearings = [];
    const rightSideBearings = [];
    let firstCharIndex;
    let lastCharIndex = 0;
    let ulUnicodeRange1 = 0;
    let ulUnicodeRange2 = 0;
    let ulUnicodeRange3 = 0;
    let ulUnicodeRange4 = 0;

    for (let i = 0; i < font.glyphs.length; i += 1) {
        const glyph = font.glyphs.get(i);
        const unicode = glyph.unicode | 0;

        if (isNaN(glyph.advanceWidth)) {
            throw new Error('Glyph ' + glyph.name + ' (' + i + '): advanceWidth is not a number.');
        }

        if (firstCharIndex > unicode || firstCharIndex === undefined) {
            // ignore .notdef char
            if (unicode > 0) {
                firstCharIndex = unicode;
            }
        }

        if (lastCharIndex < unicode) {
            lastCharIndex = unicode;
        }

        const position = os2.getUnicodeRange(unicode);
        if (position < 32) {
            ulUnicodeRange1 |= 1 << position;
        } else if (position < 64) {
            ulUnicodeRange2 |= 1 << position - 32;
        } else if (position < 96) {
            ulUnicodeRange3 |= 1 << position - 64;
        } else if (position < 123) {
            ulUnicodeRange4 |= 1 << position - 96;
        } else {
            throw new Error('Unicode ranges bits > 123 are reserved for internal usage');
        }
        // Get metrics for ALL glyphs including .notdef
        // The head table bounds must include every glyph in the font
        const metrics = glyph.getMetrics();
        xMins.push(metrics.xMin);
        yMins.push(metrics.yMin);
        xMaxs.push(metrics.xMax);
        yMaxs.push(metrics.yMax);
        leftSideBearings.push(metrics.leftSideBearing);
        rightSideBearings.push(metrics.rightSideBearing);
        advanceWidths.push(glyph.advanceWidth);
    }

    // Compute xMaxExtent: max(lsb + (xMax - xMin)) for each glyph
    let xMaxExtent = 0;
    for (let i = 0; i < xMins.length; i++) {
        const extent = leftSideBearings[i] + (xMaxs[i] - xMins[i]);
        if (extent > xMaxExtent) {
            xMaxExtent = extent;
        }
    }

    // OS/2 xAvgCharWidth should be average of all non-zero width glyphs (OpenType spec)
    const nonZeroAdvanceWidths = advanceWidths.filter(w => w > 0);

    const globals = {
        xMin: xMins.length > 0 ? Math.min.apply(null, xMins) : 0,
        yMin: yMins.length > 0 ? Math.min.apply(null, yMins) : 0,
        xMax: xMaxs.length > 0 ? Math.max.apply(null, xMaxs) : 0,
        yMax: yMaxs.length > 0 ? Math.max.apply(null, yMaxs) : 0,
        advanceWidthMax: advanceWidths.length > 0 ? Math.max.apply(null, advanceWidths) : 0,
        // xAvgCharWidth should be average of non-zero width glyphs only (per OpenType spec)
        advanceWidthAvg: nonZeroAdvanceWidths.length > 0 ? average(nonZeroAdvanceWidths) : 0,
        minLeftSideBearing: leftSideBearings.length > 0 ? Math.min.apply(null, leftSideBearings) : 0,
        maxLeftSideBearing: leftSideBearings.length > 0 ? Math.max.apply(null, leftSideBearings) : 0,
        minRightSideBearing: rightSideBearings.length > 0 ? Math.min.apply(null, rightSideBearings) : 0,
        xMaxExtent: xMaxExtent
    };
    
    // Ensure all values are finite numbers
    for (const key of Object.keys(globals)) {
        if (!Number.isFinite(globals[key])) {
            globals[key] = 0;
        }
    }
    
    globals.ascender = font.ascender;
    globals.descender = font.descender;
    const explicitHhea = font.tables.hhea || {};
    const explicitOs2 = font.tables.os2 || {};
    const hheaAscender = explicitHhea.ascender !== undefined ? explicitHhea.ascender : globals.ascender;
    const hheaDescender = explicitHhea.descender !== undefined ? explicitHhea.descender : globals.descender;
    const hheaLineGap = explicitHhea.lineGap !== undefined ? explicitHhea.lineGap : 0;

    // macStyle bits must agree with the fsSelection bits
    let macStyle = 0;
    if (font.weightClass >= 600) {
        macStyle |= font.macStyleValues.BOLD;
    }
    if (font.italicAngle < 0) {
        macStyle |= font.macStyleValues.ITALIC;
    }
    
    // Parse version from name table to sync with head.fontRevision
    let fontRevision = 1.0;
    const versionString = font.getEnglishName ? font.getEnglishName('version') : null;
    if (versionString) {
        // Parse version number from string like "Version 3.001" or "3.001"
        const match = versionString.match(/(\d+)\.?(\d*)/);
        if (match) {
            const major = parseInt(match[1], 10);
            const minor = match[2] ? parseInt(match[2].padEnd(3, '0').slice(0, 3), 10) : 0;
            fontRevision = major + minor / 1000;
        }
    }
    // Convert fontRevision to 16.16 fixed-point format for FIXED encoding
    const fontRevisionFixed = Math.round(fontRevision * 65536);

    /** @type {import('../table.mjs').Table} */
    const headTable = timeStep(timingSink, 'serializeHeadTableMs', () => head.make({
        flags: 3, // 00000011 (baseline for font at y=0; left sidebearing point at x=0)
        unitsPerEm: font.unitsPerEm,
        xMin: globals.xMin,
        yMin: globals.yMin,
        xMax: globals.xMax,
        yMax: globals.yMax,
        lowestRecPPEM: 3,
        macStyle: macStyle,
        createdTimestamp: font.createdTimestamp,
        fontRevision: fontRevisionFixed
    }));

    // The text caret leans with the italic angle: rise/run = 1/tan(angle), as the
    // OpenType hhea description asks (an upright caret in an italic font sits wrong).
    const italicAngle = Number(font.italicAngle) || 0;
    const caret = italicAngle !== 0
        ? {caretSlopeRise: font.unitsPerEm, caretSlopeRun: Math.round(font.unitsPerEm * Math.tan(-italicAngle * Math.PI / 180))}
        : {
            caretSlopeRise: Number.isFinite(font.tables.hhea?.caretSlopeRise) ? font.tables.hhea.caretSlopeRise : 1,
            caretSlopeRun: Number.isFinite(font.tables.hhea?.caretSlopeRun) ? font.tables.hhea.caretSlopeRun : 0,
        };
    const hheaTable = timeStep(timingSink, 'serializeHheaTableMs', () => hhea.make({
        ...caret,
        ascender: hheaAscender,
        descender: hheaDescender,
        lineGap: hheaLineGap,
        advanceWidthMax: globals.advanceWidthMax,
        minLeftSideBearing: globals.minLeftSideBearing,
        minRightSideBearing: globals.minRightSideBearing,
        xMaxExtent: globals.xMaxExtent,
        numberOfHMetrics: font.glyphs.length,
    }));

    // Determine if we need TrueType outlines (glyf) instead of CFF
    // gvar table only works with TrueType outlines, so if we have gvar, we must use glyf+loca
    // Also use TrueType outlines if the font was originally TrueType (outlinesFormat === 'truetype')
    const hasGvarData = font.tables.gvar && font.tables.gvar.glyphVariations && 
                        Object.keys(font.tables.gvar.glyphVariations).length > 0;
    const isTrueTypeFont = font.outlinesFormat === 'truetype';
    const useTrueTypeOutlines = hasGvarData || isTrueTypeFont;

    // Compute maxp values from glyphs for TrueType fonts (required for macOS validation)
    // Outline counts come from the glyphs; hinting limits from the font (tables.maxp),
    // never below what its programs need where that can be counted.
    const maxpValues = useTrueTypeOutlines ? {...computeMaxpValues(font.glyphs), ...hintingLimits(font.tables, font.glyphs)} : {};
    const maxpTable = timeStep(timingSink, 'serializeMaxpTableMs', () => maxp.make(font.glyphs.length, useTrueTypeOutlines, maxpValues));

    // OS/2 sTypo* metrics should match hhea to produce consistent linespacing
    // across Mac, GNU+Linux and Windows
    // We still start from font.tables.os2 so explicit caller-provided values are
    // preserved, then selectively override the fields we intentionally normalize.
    // Preserve original fsType if defined, otherwise default to Print & Preview (bit 4 = 0x0004)
    // Use !== undefined to also preserve fsType=0 (Installable embedding)
    const existingFsType = font.tables.os2 && font.tables.os2.fsType;
    const fsType = existingFsType !== undefined ? existingFsType : 0x0004;
    const typoAscender = explicitOs2.sTypoAscender !== undefined ? explicitOs2.sTypoAscender : hheaAscender;
    const typoDescender = explicitOs2.sTypoDescender !== undefined ? explicitOs2.sTypoDescender : hheaDescender;
    const typoLineGap = explicitOs2.sTypoLineGap !== undefined ? explicitOs2.sTypoLineGap : hheaLineGap;
    const winAscent = explicitOs2.usWinAscent !== undefined ? explicitOs2.usWinAscent : globals.yMax;
    const winDescent = explicitOs2.usWinDescent !== undefined ? explicitOs2.usWinDescent : Math.abs(globals.yMin);
    const xHeight = explicitOs2.sxHeight !== undefined
        ? explicitOs2.sxHeight
        : metricsForChar(font, 'xyvw', {yMax: Math.round(globals.ascender / 2)}).yMax;
    const capHeight = explicitOs2.sCapHeight !== undefined
        ? explicitOs2.sCapHeight
        : metricsForChar(font, 'HIKLEFJMNTZBDPRAGOQSUVWXY', globals).yMax;
    
    const os2Table = timeStep(timingSink, 'serializeOs2TableMs', () => os2.make(Object.assign({}, font.tables.os2, {
        xAvgCharWidth: Math.round(globals.advanceWidthAvg),
        usFirstCharIndex: firstCharIndex,
        usLastCharIndex: lastCharIndex,
        ulUnicodeRange1: ulUnicodeRange1,
        ulUnicodeRange2: ulUnicodeRange2,
        ulUnicodeRange3: ulUnicodeRange3,
        ulUnicodeRange4: ulUnicodeRange4,
        // OS/2 sTypo* values match hhea values for consistent linespacing
        sTypoAscender: typoAscender,
        sTypoDescender: typoDescender,
        sTypoLineGap: typoLineGap,
        usWinAscent: winAscent,
        usWinDescent: winDescent,
        fsType: fsType, // Embedding permissions (Fontwerk requires bit 4)
        ulCodePageRange1: 1, // FIXME: hard-code Latin 1 support for now
        sxHeight: xHeight,
        sCapHeight: capHeight,
        usDefaultChar: font.hasChar(' ') ? 32 : 0, // Use space as the default character, if available.
        usBreakChar: font.hasChar(' ') ? 32 : 0, // Use space as the break character, if available.
    })));

    const hmtxTable = timeStep(timingSink, 'serializeHmtxTableMs', () => hmtx.make(font.glyphs));
    const cmapTable = timeStep(timingSink, 'serializeCmapTableMs', () => cmap.make(font.glyphs));

    const englishFamilyName = font.getEnglishName('fontFamily');
    const englishStyleName = font.getEnglishName('fontSubfamily');
    
    // Ensure fullName starts with familyName (required by fontspector)
    let englishFullName = font.getEnglishName('fullName');
    if (!englishFullName || !englishFullName.startsWith(englishFamilyName)) {
        englishFullName = englishFamilyName + ' ' + englishStyleName;
    }
    
    let postScriptName = font.getEnglishName('postScriptName');
    if (!postScriptName) {
        postScriptName = (englishFamilyName + '-' + englishStyleName).replace(/\s/g, '');
    }

    // Deep copy names to avoid mutating the original font object
    const names = {};
    for (let platform in font.names) {
        names[platform] = {};
        for (let key in font.names[platform]) {
            // Each name value is an object like {en: 'string', ...}
            names[platform][key] = { ...font.names[platform][key] };
        }
    }

    names.unicode = names.unicode || {};
    names.macintosh = names.macintosh || {};
    names.windows = names.windows || {};

    const fontNamesUnicode = font.names.unicode || {};
    const fontNamesMacintosh = font.names.macintosh || {};
    const fontNamesWindows = font.names.windows || {};

    // Since we're only outputting windows platform entries (to avoid ltag/Mac entries),
    // ensure windows has all the best values from other platforms.
    // Priority: unicode (most likely to be user-modified) > windows > macintosh
    const namesToSync = ['fontFamily', 'fontSubfamily', 'fullName', 'postScriptName', 'version', 
        'copyright', 'trademark', 'manufacturer', 'designer', 'description',
        'manufacturerURL', 'designerURL', 'license', 'licenseURL',
        'preferredFamily', 'preferredSubfamily', 'uniqueID'];
    
    for (const nameKey of namesToSync) {
        if (!names.windows[nameKey] || 
            (fontNamesUnicode[nameKey] && JSON.stringify(fontNamesUnicode[nameKey]) !== JSON.stringify(fontNamesWindows[nameKey]))) {
            // Use unicode value if it differs from windows (meaning user modified unicode)
            names.windows[nameKey] = fontNamesUnicode[nameKey] || fontNamesWindows[nameKey] || fontNamesMacintosh[nameKey];
        }
    }

    // do this as a loop to reduce redundant code
    for (const platform of ['unicode', 'macintosh', 'windows']) {

        names[platform] = names[platform] || {};

        if (!names[platform].uniqueID) {
            names[platform].uniqueID = {en: (font.getEnglishName('manufacturer') || 'NONE') + ':' + englishFullName};
        }

        if (!names[platform].postScriptName) {
            names[platform].postScriptName = {en: postScriptName};
        }
        
        // Ensure fullName is set and starts with family name
        if (!names[platform].fullName) {
            names[platform].fullName = {en: englishFullName};
        }
    }

    // Ensure windows fullName is always set correctly (most important for apps)
    if (!names.windows.fullName || !Object.values(names.windows.fullName)[0]?.startsWith(englishFamilyName)) {
        names.windows.fullName = {en: englishFullName};
    }

    // Typographic names are authored or supplied by the constructor for non-RIBBI
    // styles. Do not manufacture redundant IDs 16/17 for Regular/Bold/Italic.

    // Ensure description (nameID 10) exists - required by some validators
    if (!names.windows.description) {
        names.windows.description = {en: englishFamilyName + ' font'};
    }
    
    // For variable fonts, ensure variationsPostScriptNamePrefix (nameID 25) exists
    // This is required by Google Fonts and should match the PostScript name prefix
    const isVariableFont = font.tables.fvar && font.tables.fvar.axes && font.tables.fvar.axes.length > 0;
    if (isVariableFont && !names.windows.variationsPostScriptNamePrefix) {
        // Name 25 identifies the variable family, including its static slope.
        // Weight/width styles vary within that family; a separate italic font
        // needs a distinct prefix. Explicit authored name 25 remains untouched.
        const family = names.windows.preferredFamily?.en || englishFamilyName;
        const style = names.windows.preferredSubfamily?.en || englishStyleName;
        const italic = /italic|oblique/i.test(style) || (font.tables.os2?.fsSelection & 1) !== 0 || font.italicAngle !== 0;
        const familyPrefix = family.replace(/[^A-Za-z0-9]/g, '') || 'Font';
        names.windows.variationsPostScriptNamePrefix = {en: familyPrefix + (italic ? 'Italic' : '')};
    }

    // No ltag table - it's an Apple AAT table not part of OpenType spec
    // Modern fonts should not include it (fontspector will flag as unwanted_aat_tables)
    const languageTags = [];
    // Skip Mac platform name entries (fontspector no_mac_entries recommendation)
    // Disable string deduplication for Apple compatibility (ftxvalidator complains about overlapping entries)
    const nameTable = timeStep(timingSink, 'serializeNameTableMs', () => _name.make(names, languageTags, { skipMacPlatform: true, noStringDedup: true }));
    // Skip ltag table creation - not needed for modern fonts

    const postTable = timeStep(timingSink, 'serializePostTableMs', () => post.make(font, { postFormat: options.postFormat, glyphNames: options.glyphNames }));
    
    const metaTable = (font.metas && Object.keys(font.metas).length > 0)
        ? timeStep(timingSink, 'serializeMetaTableMs', () => meta.make(font.metas))
        : undefined;

    // The order does not matter because makeSfntTable() will sort them.
    const tables = [headTable, hheaTable, maxpTable, os2Table, nameTable, cmapTable, postTable, hmtxTable];
    
    if (useTrueTypeOutlines) {
        // Use TrueType outlines (glyf + loca) for variable fonts with gvar
        const glyfResult = timeStep(timingSink, 'serializeGlyfSourceMs', () => glyf.make(font.glyphs));
        
        // Determine if we can use short loca format (all offsets fit in 16-bit when divided by 2)
        const maxOffset = glyfResult.offsets[glyfResult.offsets.length - 1];
        const useShortLoca = maxOffset < 65536 * 2;
        
        // Update head table with indexToLocFormat
        (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (headTable))).indexToLocFormat = useShortLoca ? 0 : 1;
        // Update the actual field in the table
        for (const field of headTable.fields) {
            if (field.name === 'indexToLocFormat') {
                field.value = useShortLoca ? 0 : 1;
                break;
            }
        }
        
        // Create loca table
        const locaTable = timeStep(timingSink, 'serializeLocaTableMs', () => loca.make(glyfResult.offsets, useShortLoca));
        tables.push(locaTable);
        
        // Create glyf table as a raw data table
        const glyfTable = timeStep(timingSink, 'serializeGlyfTableMs', () => new table.Table('glyf', [
            { name: 'glyphs', type: 'LITERAL', value: Array.from(glyfResult.glyfData) }
        ]));
        tables.push(glyfTable);
    } else {
        // Use CFF outlines
        const useCFFtable = font.tables.cff || font.tables.cff2;
        // Prefer CFF2 when the font already has CFF2 table (which has proper vstore and blend operators)
        // CFF1 fonts with fvar are converted to TTF (glyf+gvar) for variable font export
        // Allow forcing CFF1 via font.options.forceCFF1
        const forceCFF1 = font.options && font.options.forceCFF1;
        const preferCFF2 = !forceCFF1 && font.tables.cff2;
        const cffVersionToWrite = preferCFF2 ? 2 : 1;
        const cffTimingKey = preferCFF2 ? 'serializeCff2TableMs' : 'serializeCffTableMs';
        const cffTable = timeStep(timingSink, cffTimingKey, () => cff.make(font.glyphs, {
            version: font.getEnglishName('version'),
            fullName: englishFullName,
            familyName: englishFamilyName,
            weightName: englishStyleName,
            postScriptName: postScriptName,
            unitsPerEm: font.unitsPerEm,
            fontBBox: [0, globals.yMin, globals.ascender, globals.advanceWidthMax],
            topDict: useCFFtable && useCFFtable.topDict || {},
        }, cffVersionToWrite));
        tables.push(cffTable);
    }

    // Ensure gasp table exists with Google Fonts recommended settings
    // All 4 flags ON (0x000F) for all sizes (0xFFFF = max ppem)
    if (!font.tables.gasp) {
        font.tables.gasp = {
            version: 1,
            numRanges: 1,
            gaspRanges: [
                { rangeMaxPPEM: 0xFFFF, rangeGaspBehavior: 0x000F }
            ]
        };
    }

    // Optional tables
    const optionalTables = {
        gdef,
        gsub,
        gpos,
        kern,
        cpal,
        colr,
        stat,
        avar,
        cvt,
        fpgm,
        prep,
        cvar,
        fvar, 
        gvar,
        hvar,
        mvar,
        gasp,
        svg,
        base,
    };

    // vhea + vmtx: vmtx.metrics is padded/truncated to the glyph count; vhea's
    // numOfLongVerMetrics, advanceHeightMax, min side bearings and yMaxExtent are computed
    // from the metrics and glyph bounds. Other vhea fields come from font.tables.vhea.
    if (font.tables.vhea && font.tables.vmtx) {
        const numGlyphs = font.glyphs.length;
        const built = vmtx.make(font.tables.vmtx, numGlyphs);
        let advanceHeightMax = 0, minTsb = Infinity, minBsb = Infinity, yMaxExtent = -Infinity;
        for (let i = 0; i < numGlyphs; i += 1) {
            const m = built.metrics[i];
            advanceHeightMax = Math.max(advanceHeightMax, m.advanceHeight);
            const gm = font.glyphs.get(i).getMetrics();
            if (!Number.isFinite(gm.yMin) || !Number.isFinite(gm.yMax)) continue;
            const extent = gm.yMax - gm.yMin;
            minTsb = Math.min(minTsb, m.topSideBearing);
            minBsb = Math.min(minBsb, m.advanceHeight - m.topSideBearing - extent);
            yMaxExtent = Math.max(yMaxExtent, m.topSideBearing + extent);
        }
        const v = font.tables.vhea;
        const half = Math.ceil(font.unitsPerEm / 2);
        tables.push(built.table, vhea.make({
            version: v.version !== undefined ? v.version : 0x00011000,
            ascender: v.ascender !== undefined ? v.ascender : half,
            descender: v.descender !== undefined ? v.descender : -half,
            lineGap: v.lineGap || 0,
            advanceHeightMax,
            minTopSideBearing: Number.isFinite(minTsb) ? Math.round(minTsb) : 0,
            minBottomSideBearing: Number.isFinite(minBsb) ? Math.round(minBsb) : 0,
            yMaxExtent: Number.isFinite(yMaxExtent) ? Math.round(yMaxExtent) : 0,
            caretSlopeRise: v.caretSlopeRise !== undefined ? v.caretSlopeRise : 0,
            caretSlopeRun: v.caretSlopeRun !== undefined ? v.caretSlopeRun : 1,
            caretOffset: v.caretOffset || 0,
            metricDataFormat: 0,
            numOfLongVerMetrics: built.numOfLongVerMetrics
        }));
    }

    const optionalTableArgs = {
        avar: [font.tables.fvar],
        fvar: [font.names],
        gdef: [font.tables.fvar],
        gvar: [font.tables.fvar],
    };

    // The GDEF item variation store (GPOS/GDEF deltas) is written optimized: identical
    // rows once, grouped by the regions and widths they need; GPOS and GDEF are written
    // with their variation indexes remapped. The font's own table objects stay as given.
    const tablesToWrite = {...font.tables};
    if (font.tables.gdef?.itemVariationStore && font.tables.fvar && options.optimizeVariationStore !== false) {
        timeStep(timingSink, 'optimizeItemVariationStoreMs', () => {
            const optimized = optimizeItemVariationStore(font.tables.gdef.itemVariationStore);
            tablesToWrite.gdef = {...remapVariationIndexes(font.tables.gdef, optimized.map), itemVariationStore: optimized.store};
            if (font.tables.gpos) tablesToWrite.gpos = remapVariationIndexes(font.tables.gpos, optimized.map);
        });
    }

    for (let tableName in optionalTables) {
        const optTable = tablesToWrite[tableName];
        if (optTable) {
            const timingKey = `serialize${tableName[0].toUpperCase()}${tableName.slice(1)}TableMs`;
            const tableData = timeStep(
                timingSink,
                timingKey,
                () => optionalTables[tableName].make.call(font, optTable, ...(optionalTableArgs[tableName] || []))
            );
            if (tableData) {
                tables.push(tableData);
            }
        }
    }

    if (metaTable) {
        tables.push(metaTable);
    }

    const sfntTable = timeStep(timingSink, 'serializeSfntAssemblyMs', () => makeSfntTable(tables));

    // Compute the font's checkSum and store it in head.checkSumAdjustment.
    const checksumEncodeStartedAt = perfNow();
    const bytes = sfntTable.encode();
    recordTiming(timingSink, 'serializeChecksumEncodeMs', checksumEncodeStartedAt);
    const checksumStartedAt = perfNow();
    const checkSum = computeCheckSum(bytes);
    recordTiming(timingSink, 'serializeChecksumComputeMs', checksumStartedAt);
    const tableFields = sfntTable.fields;
    let checkSumAdjusted = false;
    for (let i = 0; i < tableFields.length; i += 1) {
        if (tableFields[i].name === 'head table') {
            tableFields[i].value.checkSumAdjustment = 0xB1B0AFBA - checkSum;
            checkSumAdjusted = true;
            break;
        }
    }

    if (!checkSumAdjusted) {
        throw new Error('Could not find head table with checkSum to adjust.');
    }

    recordTiming(timingSink, 'serializeTablesTotalMs', totalStartedAt);

    return sfntTable;
}

export default { make: makeSfntTable, fontToTable: fontToSfntTable, computeCheckSum };
