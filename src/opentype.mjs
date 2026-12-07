// opentype.js
// https://github.com/opentypejs/opentype.js
// (c) 2015 Frederik De Bleser
// opentype.js may be freely distributed under the MIT license.

import { tinf_uncompress as inflate } from './tiny-inflate@1.0.3.esm.mjs'; // from code4fukui/tiny-inflate-es
import { isNode } from './util.mjs';
import Font from './font.mjs';
import Glyph from './glyph.mjs';
import { CmapEncoding, GlyphNames, addGlyphNames } from './encoding.mjs';
import parse from './parse.mjs';
import BoundingBox from './bbox.mjs';
import Path from './path.mjs';
import cpal from './tables/cpal.mjs';
import colr from './tables/colr.mjs';
import { PaintFormat, CompositeMode } from './tables/colr.mjs';
import cmap from './tables/cmap.mjs';
import cff from './tables/cff.mjs';
import stat from './tables/stat.mjs';
import fvar from './tables/fvar.mjs';
import gvar from './tables/gvar.mjs';
import cvar from './tables/cvar.mjs';
import avar from './tables/avar.mjs';
import hvar from './tables/hvar.mjs';
import mvar from './tables/mvar.mjs';
import glyf, { pathToPoints, cubicToQuadratics } from './tables/glyf.mjs';
import gdef from './tables/gdef.mjs';
import gpos, { packPairPosFormat1Lookup } from './tables/gpos.mjs';
import gsub from './tables/gsub.mjs';
import head from './tables/head.mjs';
import hhea from './tables/hhea.mjs';
import hmtx from './tables/hmtx.mjs';
import { convertCFF2ToTTF, convertTTFToCFF2, convertStaticCFFToTTF, convertStaticTTFToCFF, convertFontFormat, quadraticToCubic } from './conversion.mjs';
import sanitize, { sanitizeFontForGoogleFonts, sanitizeFontForExport } from './sanitize.mjs';
import kern from './tables/kern.mjs';
import ltag from './tables/ltag.mjs';
import loca from './tables/loca.mjs';
import maxp from './tables/maxp.mjs';
import _name from './tables/name.mjs';
import os2 from './tables/os2.mjs';
import post from './tables/post.mjs';
import meta from './tables/meta.mjs';
import gasp from './tables/gasp.mjs';
import base from './tables/base.mjs';
import vhea from './tables/vhea.mjs';
import vmtx from './tables/vmtx.mjs';
import svg from './tables/svg.mjs';
import { PaletteManager } from './palettes.mjs';
import { parseColor, formatColor } from './tables/cpal.mjs';
import { VariationManager } from './variation.mjs';
/**
 * The opentype library.
 * @namespace opentype
 */

// File loaders /////////////////////////////////////////////////////////
/**
 * Loads a font from a file. The callback throws an error message as the first parameter if it fails
 * and the font as an ArrayBuffer in the second parameter if it succeeds.
 * @param  {string} path - The path of the file
 * @param  {Function} callback - The function to call when the font load completes
 */
function loadFromFile(path, callback) {
    import(/** @type {string} */ ('fs')).then(fs => {
        fs.readFile(path, function(err, buffer) {
            if (err) {
                return callback(err.message);
            }
            callback(null, buffer);
        });
    }).catch(() => callback('Font could not be loaded: fs unavailable'));
}

/**
 * Loads a font from a URL. The callback throws an error message as the first parameter if it fails
 * and the font as an ArrayBuffer in the second parameter if it succeeds.
 * @param  {string} url - The URL of the font file.
 * @param  {Function} callback - The function to call when the font load completes
 */
function loadFromUrl(url, callback) {

    if (typeof XMLHttpRequest !== 'undefined') {
        // Browser environment, we use XHR.

        const request = new XMLHttpRequest();
        request.open('get', url, true);
        request.responseType = 'arraybuffer';
        request.onload = function() {
            if (request.response) {
                return callback(null, request.response);
            } else {
                return callback('Font could not be loaded: ' + request.statusText);
            }
        };

        request.onerror = function() {
            callback('Font could not be loaded');
        };

        request.send();










    } else if (isNode()) {
        // Node environment; prefer global fetch if available (Node 18+)
        if (typeof fetch === 'function') {
            fetch(url).then(async (res) => {
                if (res.status === 301 || res.status === 302) {
                    const loc = res.headers.get('location');
                    if (loc) return loadFromUrl(loc, callback);
                }
                const ab = await res.arrayBuffer();
                callback(null, ab);
            }).catch(err => callback(err, undefined));
        } else {
            // Fallback to built-in http/https via dynamic import
            const isHttps = url.startsWith('https:');
            (isHttps ? import(/** @type {string} */ ('https')) : import(/** @type {string} */ ('http'))).then(mod => {
                const lib = mod.default || mod;
                const request = lib.request(url, res => {
                    if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
                        return loadFromUrl(res.headers.location, callback);
                    }
                    res.setEncoding('binary');
                    const chunks = [];
                    res.on('data', chunk => chunks.push(/** @type {{Buffer: {from: Function}}} */ (/** @type {unknown} */ (globalThis)).Buffer.from(chunk, 'binary')));
                    res.on('end', () => {
                        const b = /** @type {{Buffer: {concat: Function}}} */ (/** @type {unknown} */ (globalThis)).Buffer.concat(chunks);
                        const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
                        callback(null, ab);
                    });
                    res.on('error', (error) => callback(error, undefined));
                });
                request.on('error', error => callback(error, undefined));
                request.end();
            }).catch(() => callback('Font could not be loaded: http(s) unavailable', undefined));
        }

    }
}

// Table Directory Entries //////////////////////////////////////////////
/**
 * Parses OpenType table entries.
 * @param  {DataView} data
 * @param  {Number} numTables
 * @return {Array<{tag: string, checksum: number, offset: number, length: number, compression: boolean}>}
 */
function parseOpenTypeTableEntries(data, numTables, directoryOffset = 0) {
    const tableEntries = [];
    let p = directoryOffset + 12;
    for (let i = 0; i < numTables; i += 1) {
        const tag = parse.getTag(data, p);
        const checksum = parse.getULong(data, p + 4);
        const tableOffset = parse.getULong(data, p + 8);
        const length = parse.getULong(data, p + 12);
        tableEntries.push({tag: tag, checksum: checksum, offset: tableOffset, length: length, compression: false});
        p += 16;
    }

    return tableEntries;
}

/**
 * Parse TTC (TrueType Collection) header and resolve the selected face offset.
 * @param {DataView} data
 * @param {{collectionIndex?: number, ttcIndex?: number, fontIndex?: number}} [opt]
 * @return {{numFonts: number, index: number, fontOffset: number}}
 */
function parseTTCHeader(data, opt = {}) {
    const numFonts = parse.getULong(data, 8);
    if (numFonts < 1) {
        throw new Error('Invalid TTC: no fonts in collection');
    }

    const requestedIndex = opt.collectionIndex ?? opt.ttcIndex ?? opt.fontIndex ?? 0;
    const index = Number.parseInt(String(requestedIndex), 10);
    if (!Number.isInteger(index) || index < 0 || index >= numFonts) {
        throw new Error(`TTC font index out of range (${index}); collection has ${numFonts} font(s)`);
    }

    const fontOffset = parse.getULong(data, 12 + (index * 4));
    if (fontOffset <= 0 || fontOffset >= data.byteLength) {
        throw new Error(`Invalid TTC font offset ${fontOffset} for index ${index}`);
    }

    return { numFonts, index, fontOffset };
}

/**
 * Parses WOFF table entries.
 * @param  {DataView} data
 * @param  {Number} numTables
 * @return {Array<{tag: string, offset: number, compression: string|boolean, compressedLength: number, length: number}>}
 */
function parseWOFFTableEntries(data, numTables) {
    const tableEntries = [];
    let p = 44; // offset to the first table directory entry.
    for (let i = 0; i < numTables; i += 1) {
        const tag = parse.getTag(data, p);
        const offset = parse.getULong(data, p + 4);
        const compLength = parse.getULong(data, p + 8);
        const origLength = parse.getULong(data, p + 12);
        let compression;
        if (compLength < origLength) {
            compression = 'WOFF';
        } else {
            compression = false;
        }

        tableEntries.push({tag: tag, offset: offset, compression: compression,
            compressedLength: compLength, length: origLength});
        p += 20;
    }

    return tableEntries;
}

/**
 * @typedef {object} TableData
 * @property {DataView} data - The DataView
 * @property {number} offset - The data offset.
 */

/**
 * @param  {DataView} data
 * @param  {{tag?: string, offset: number, compression: string|boolean, compressedLength?: number, length: number}} tableEntry
 * @return {TableData}
 */
function uncompressTable(data, tableEntry) {
    if (tableEntry.compression === 'WOFF') {
        const inBuffer = new Uint8Array(data.buffer, tableEntry.offset + 2, tableEntry.compressedLength - 2);
        const outBuffer = new Uint8Array(tableEntry.length);
        inflate(inBuffer, outBuffer);
        if (outBuffer.byteLength !== tableEntry.length) {
            throw new Error('Decompression error: ' + tableEntry.tag + ' decompressed length doesn\'t match recorded length');
        }

        const view = new DataView(outBuffer.buffer, 0);
        return {data: view, offset: 0};
    } else {
        return {data: data, offset: tableEntry.offset};
    }
}

// Public API ///////////////////////////////////////////////////////////

/**
 * List the table tags in a font binary without fully parsing it.
 * Useful for detecting font capabilities (e.g. COLR, CBDT, glyf) before a full parse.
 * @param  {ArrayBuffer} buffer - The font file data
 * @return {{tags: Set<string>, isTrueType: boolean, isCFF: boolean, isWOFF: boolean, isCollection: boolean, isValid: boolean, tableEntries: Array<{tag: string, offset: number, compression: string|boolean, length: number}>, collectionNumFonts?: number, collectionIndex?: number}}
 */
function listTables(buffer, opt = {}) {
    if (buffer.constructor !== ArrayBuffer) {
        buffer = new Uint8Array(buffer).buffer;
    }
    const data = new DataView(buffer, 0);
    let headerOffset = 0;
    let signature = parse.getTag(data, 0);
    const result = {
        tags: new Set(),
        isTrueType: false,
        isCFF: false,
        isWOFF: false,
        isCollection: false,
        isValid: false,
        tableEntries: []
    };

    if (signature === 'ttcf') {
        const ttc = parseTTCHeader(data, opt);
        result.isCollection = true;
        result.collectionNumFonts = ttc.numFonts;
        result.collectionIndex = ttc.index;
        headerOffset = ttc.fontOffset;
        signature = parse.getTag(data, headerOffset);
    }

    let numTables;
    if (signature === String.fromCharCode(0, 1, 0, 0) || signature === 'true' || signature === 'typ1') {
        result.isTrueType = true;
        result.isValid = true;
        numTables = parse.getUShort(data, headerOffset + 4);
        result.tableEntries = parseOpenTypeTableEntries(data, numTables, headerOffset);
    } else if (signature === 'OTTO') {
        result.isCFF = true;
        result.isValid = true;
        numTables = parse.getUShort(data, headerOffset + 4);
        result.tableEntries = parseOpenTypeTableEntries(data, numTables, headerOffset);
    } else if (signature === 'wOFF') {
        result.isWOFF = true;
        result.isValid = true;
        const flavor = parse.getTag(data, headerOffset + 4);
        if (flavor === String.fromCharCode(0, 1, 0, 0)) {
            result.isTrueType = true;
        } else if (flavor === 'OTTO') {
            result.isCFF = true;
        }
        numTables = parse.getUShort(data, headerOffset + 12);
        result.tableEntries = parseWOFFTableEntries(new DataView(buffer, headerOffset), numTables);
    } else {
        return result; // invalid signature
    }

    for (const entry of result.tableEntries) {
        result.tags.add(entry.tag);
    }
    return result;
}

/**
 * Parse the OpenType file data (as an ArrayBuffer) and return a Font object.
 * Throws an error if the font could not be parsed.
 * @param  {ArrayBuffer} buffer
 * @param  {Record<string, unknown>} [opt] - options for parsing
 * @return {Font}
 */
function parseBuffer(buffer, opt={}) {
    let indexToLocFormat;
    let ltagTable;

    // Since the constructor can also be called to create new fonts from scratch, we indicate this
    // should be an empty font that we'll fill with our own data.
    const font = new Font({empty: true});

    if (buffer.constructor !== ArrayBuffer) { // convert node Buffer
        buffer = new Uint8Array(buffer).buffer;
    }
    // OpenType fonts use big endian byte ordering.
    // We can't rely on typed array view types, because they operate with the endianness of the host computer.
    // Instead we use DataViews where we can specify endianness.
    let data = new DataView(buffer, 0);
    let tableDirectoryOffset = 0;
    let numTables;
    let tableEntries = [];
    let signature = parse.getTag(data, 0);

    if (signature === 'ttcf') {
        const ttc = parseTTCHeader(data, opt);
        tableDirectoryOffset = ttc.fontOffset;
        signature = parse.getTag(data, tableDirectoryOffset);
        font.collection = {
            index: ttc.index,
            numFonts: ttc.numFonts,
            format: 'ttc'
        };
    }

    if (signature === String.fromCharCode(0, 1, 0, 0) || signature === 'true' || signature === 'typ1') {
        font.outlinesFormat = 'truetype';
        numTables = parse.getUShort(data, tableDirectoryOffset + 4);
        tableEntries = parseOpenTypeTableEntries(data, numTables, tableDirectoryOffset);
    } else if (signature === 'OTTO') {
        font.outlinesFormat = 'cff';
        numTables = parse.getUShort(data, tableDirectoryOffset + 4);
        tableEntries = parseOpenTypeTableEntries(data, numTables, tableDirectoryOffset);
    } else if (signature === 'wOFF') {
        const flavor = parse.getTag(data, tableDirectoryOffset + 4);
        if (flavor === String.fromCharCode(0, 1, 0, 0)) {
            font.outlinesFormat = 'truetype';
        } else if (flavor === 'OTTO') {
            font.outlinesFormat = 'cff';
        } else {
            throw new Error('Unsupported OpenType flavor ' + signature);
        }

        numTables = parse.getUShort(data, tableDirectoryOffset + 12);
        tableEntries = parseWOFFTableEntries(new DataView(buffer, tableDirectoryOffset), numTables);
    } else if (signature === 'wOF2') {
        var issue = 'https://github.com/opentypejs/opentype.js/issues/183#issuecomment-1147228025';
        throw new Error('WOFF2 require an external decompressor library, see examples at: ' + issue);
    } else {
        throw new Error('Unsupported OpenType signature ' + signature);
    }

    let cffTableEntry;
    let cff2TableEntry;
    let fvarTableEntry;
    let statTableEntry;
    let gvarTableEntry;
    let cvarTableEntry;
    let avarTableEntry;
    let glyfTableEntry;
    let gdefTableEntry;
    let gposTableEntry;
    let gsubTableEntry;
    let hmtxTableEntry;
    let vmtxTableEntry;
    let hvarTableEntry;
    let mvarTableEntry;
    let kernTableEntry;
    let locaTableEntry;
    let nameTableEntry;
    let metaTableEntry;
    let p;

    for (let i = 0; i < numTables; i += 1) {
        const tableEntry = tableEntries[i];
        let table;
        switch (tableEntry.tag) {
            case 'avar':
                avarTableEntry = tableEntry;
                break;
            case 'cmap':
                table = uncompressTable(data, tableEntry);
                font.tables.cmap = cmap.parse(table.data, table.offset);
                font.encoding = /** @type {import('./encoding.mjs').DefaultEncoding} */ (/** @type {unknown} */ (new CmapEncoding(/** @type {{glyphIndexMap: Record<string, number>}} */ (font.tables.cmap))));
                break;
            case 'cvt ' :
                table = uncompressTable(data, tableEntry);
                p = new parse.Parser(table.data, table.offset);
                font.tables.cvt = p.parseShortList(tableEntry.length / 2);
                break;
            case 'fvar':
                fvarTableEntry = tableEntry;
                break;
            case 'STAT':
                statTableEntry = tableEntry;
                break;
            case 'gvar':
                gvarTableEntry = tableEntry;
                break;
            case 'cvar':
                cvarTableEntry = tableEntry;
                break;
            case 'fpgm' :
                table = uncompressTable(data, tableEntry);
                p = new parse.Parser(table.data, table.offset);
                font.tables.fpgm = p.parseByteList(tableEntry.length);
                break;
            case 'head': {
                table = uncompressTable(data, tableEntry);
                font.tables.head = head.parse(table.data, table.offset);
                const headTable = /** @type {{unitsPerEm: number, indexToLocFormat: number}} */ (font.tables.head);
                font.unitsPerEm = headTable.unitsPerEm;
                indexToLocFormat = headTable.indexToLocFormat;
                break;
            }
            case 'hhea': {
                table = uncompressTable(data, tableEntry);
                font.tables.hhea = hhea.parse(table.data, table.offset);
                const hheaTable = /** @type {{ascender: number, descender: number, numberOfHMetrics: number}} */ (font.tables.hhea);
                font.ascender = hheaTable.ascender;
                font.descender = hheaTable.descender;
                font.numberOfHMetrics = hheaTable.numberOfHMetrics;
                break;
            }
            case 'HVAR':
                hvarTableEntry = tableEntry;
                break;
            case 'MVAR':
                mvarTableEntry = tableEntry;
                break;
            case 'hmtx':
                hmtxTableEntry = tableEntry;
                break;
            case 'ltag':
                table = uncompressTable(data, tableEntry);
                ltagTable = ltag.parse(table.data, table.offset);
                break;
            case 'COLR':
                table = uncompressTable(data, tableEntry);
                font.tables.colr = colr.parse(table.data, table.offset);
                break;
            case 'CPAL':
                table = uncompressTable(data, tableEntry);
                font.tables.cpal = cpal.parse(table.data, table.offset);
                break;
            case 'maxp': {
                table = uncompressTable(data, tableEntry);
                font.tables.maxp = maxp.parse(table.data, table.offset);
                font.numGlyphs = /** @type {{numGlyphs: number}} */ (font.tables.maxp).numGlyphs;
                break;
            }
            case 'name':
                nameTableEntry = tableEntry;
                break;
            case 'OS/2':
                table = uncompressTable(data, tableEntry);
                font.tables.os2 = os2.parse(table.data, table.offset);
                break;
            case 'post':
                table = uncompressTable(data, tableEntry);
                font.tables.post = post.parse(table.data, table.offset);
                font.glyphNames = new GlyphNames(/** @type {{version: number, numberOfGlyphs: number, glyphNameIndex: number[], names: string[]}} */ (font.tables.post));
                break;
            case 'prep' :
                table = uncompressTable(data, tableEntry);
                p = new parse.Parser(table.data, table.offset);
                font.tables.prep = p.parseByteList(tableEntry.length);
                break;
            case 'glyf':
                glyfTableEntry = tableEntry;
                break;
            case 'loca':
                locaTableEntry = tableEntry;
                break;
            case 'CFF ':
                cffTableEntry = tableEntry;
                break;
            case 'CFF2':
                cff2TableEntry = tableEntry;
                break;
            case 'kern':
                kernTableEntry = tableEntry;
                break;
            case 'GDEF':
                gdefTableEntry = tableEntry;
                break;
            case 'GPOS':
                gposTableEntry = tableEntry;
                break;
            case 'GSUB':
                gsubTableEntry = tableEntry;
                break;
            case 'meta':
                metaTableEntry = tableEntry;
                break;
            case 'BASE':
                table = uncompressTable(data, tableEntry);
                font.tables.base = base.parse(table.data, table.offset);
                break;
            case 'vhea':
                table = uncompressTable(data, tableEntry);
                font.tables.vhea = vhea.parse(table.data, table.offset);
                break;
            case 'vmtx':
                vmtxTableEntry = tableEntry;
                break;
            case 'gasp':
                table = uncompressTable(data, tableEntry);
                font.tables.gasp = gasp.parse(table.data, table.offset);
                break;
            case 'SVG ':
                table = uncompressTable(data, tableEntry);
                font.tables.svg = svg.parse(table.data, table.offset);
                break;
            default:
                // console.info(`Skipping unsupported table ${tableEntry.tag}`);
                break;
        }
    }

    const nameTable = uncompressTable(data, nameTableEntry);
    font.tables.name = _name.parse(nameTable.data, nameTable.offset, ltagTable);
    font.names = font.tables.name;

    if (glyfTableEntry && locaTableEntry) {
        const shortVersion = indexToLocFormat === 0;
        const locaTable = uncompressTable(data, locaTableEntry);
        const locaOffsets = loca.parse(locaTable.data, locaTable.offset, font.numGlyphs, shortVersion);
        const glyfTable = uncompressTable(data, glyfTableEntry);
        font.glyphs = glyf.parse(glyfTable.data, glyfTable.offset, locaOffsets, font, opt);
    } else if (cffTableEntry) {
        const cffTable = uncompressTable(data, cffTableEntry);
        cff.parse(cffTable.data, cffTable.offset, font, opt);
    } else if (cff2TableEntry) {
        const cffTable2 = uncompressTable(data, cff2TableEntry);
        cff.parse(cffTable2.data, cffTable2.offset, font, opt);
    } else {
        throw new Error('Font doesn\'t contain TrueType, CFF or CFF2 outlines.');
    }

    const hmtxTable = uncompressTable(data, hmtxTableEntry);
    hmtx.parse(font, hmtxTable.data, hmtxTable.offset, font.numberOfHMetrics, font.numGlyphs, font.glyphs, opt);
    addGlyphNames(font, opt);

    if (vmtxTableEntry && font.tables.vhea) {
        const vmtxTable = uncompressTable(data, vmtxTableEntry);
        font.tables.vmtx = vmtx.parse(vmtxTable.data, vmtxTable.offset, /** @type {{numOfLongVerMetrics: number}} */ (font.tables.vhea).numOfLongVerMetrics, font.numGlyphs);
    }

    if (kernTableEntry) {
        const kernTable = uncompressTable(data, kernTableEntry);
        font.kerningPairs = /** @type {Record<string, number>} */ (kern.parse(kernTable.data, kernTable.offset));
    } else {
        font.kerningPairs = /** @type {Record<string, number>} */ ({});
    }

    if (gdefTableEntry) {
        const gdefTable = uncompressTable(data, gdefTableEntry);
        font.tables.gdef = gdef.parse(gdefTable.data, gdefTable.offset);
    }

    if (gposTableEntry) {
        const gposTable = uncompressTable(data, gposTableEntry);
        font.tables.gpos = gpos.parse(gposTable.data, gposTable.offset);
        font.position.init();
    }

    if (gsubTableEntry) {
        const gsubTable = uncompressTable(data, gsubTableEntry);
        font.tables.gsub = gsub.parse(gsubTable.data, gsubTable.offset);
    }

    if (fvarTableEntry) {
        const fvarTable = uncompressTable(data, fvarTableEntry);
        font.tables.fvar = fvar.parse(fvarTable.data, fvarTable.offset, font.names);
    }

    if (statTableEntry) {
        const statTable = uncompressTable(data, statTableEntry);
        font.tables.stat = stat.parse(statTable.data, statTable.offset, font.tables.fvar);
    }

    if (gvarTableEntry) {
        if (!fvarTableEntry) {
            console.warn('This font provides a gvar table, but no fvar table, which is required for variable fonts.');
        }
        if (!glyfTableEntry) {
            console.warn('This font provides a gvar table, but no glyf table. Glyph variation only works with TrueType outlines.');
        }
        const gvarTable = uncompressTable(data, gvarTableEntry);
        font.tables.gvar = gvar.parse(gvarTable.data, gvarTable.offset, font.tables.fvar, font.glyphs);
    }

    if (cvarTableEntry) {
        if (!fvarTableEntry) {
            console.warn('This font provides a cvar table, but no fvar table, which is required for variable fonts.');
        }
        if (!font.tables.cvt) {
            console.warn('This font provides a cvar table, but no cvt table which could be made variable.');
        }
        if (!glyfTableEntry) {
            console.warn('This font provides a gvar table, but no glyf table. Glyph variation only works with TrueType outlines.');
        }
        const cvarTable = uncompressTable(data, cvarTableEntry);
        font.tables.cvar = cvar.parse(cvarTable.data, cvarTable.offset, font.tables.fvar, font.tables.cvt || []);
    }

    if (avarTableEntry) {
        if (!fvarTableEntry) {
            console.warn('This font provides an avar table, but no fvar table, which is required for variable fonts.');
        }
        const avarTable = uncompressTable(data, avarTableEntry);
        font.tables.avar = avar.parse(avarTable.data, avarTable.offset, font.tables.fvar);
    }

    if (hvarTableEntry) {
        if (!fvarTableEntry) {
            console.warn('This font provides an HVAR table, but no fvar table, which is required for variable fonts.');
        }

        if (!hmtxTableEntry) {
            console.warn('This font provides an HVAR table, but no hmtx table to vary.');
        }

        const hvarTable = uncompressTable(data, hvarTableEntry);
        font.tables.hvar = hvar.parse(hvarTable.data, hvarTable.offset, font.tables.fvar);
    }

    if (mvarTableEntry) {
        if (!fvarTableEntry) {
            console.warn('This font provides an MVAR table, but no fvar table, which is required for variable fonts.');
        }
        const mvarTable = uncompressTable(data, mvarTableEntry);
        font.tables.mvar = mvar.parse(mvarTable.data, mvarTable.offset);
    }

    if (metaTableEntry) {
        const metaTable = uncompressTable(data, metaTableEntry);
        font.tables.meta = meta.parse(metaTable.data, metaTable.offset);
        font.metas = /** @type {Record<string, unknown>} */ (font.tables.meta);
    }
    
    font.palettes = new PaletteManager(font);

    return font;
}

/**
 * Asynchronously load the font from a URL or a filesystem. When done, call the callback
 * with two arguments `(err, font)`. The `err` will be null on success,
 * the `font` is a Font object.
 * We use the node.js callback convention so that
 * opentype.js can integrate with frameworks like async.js.
 * @alias opentype.load
 * @param  {string} url - The URL of the font to load.
 * @param  {Function} callback - The callback.
 */
function load(url, callback, opt = {}) {
    const isNode = typeof window === 'undefined';
    const loadFn = isNode && !opt.isUrl ? loadFromFile : loadFromUrl;

    return new Promise((resolve, reject) => {
        loadFn(url, function(err, buffer) {
            if (err) {
                if (callback) {
                    return callback(err);
                } else {
                    reject(err);
                }
            }
            let font;
            try {
                font = parseBuffer(buffer, opt);
            } catch (e) {
                if (callback) {
                    return callback(e, null);
                } else {
                    reject(e);
                }
            }
            if (callback) {
                return callback(null, font);
            } else {
                resolve(font);
            }
        });
    });
}

/**
 * Synchronously load the font from a URL or file.
 * When done, returns the font object or throws an error.
 * @alias opentype.loadSync
 * @return {Font}
 */
function loadSync() {
    throw new Error('loadSync is only supported in Node.js; use parse(fs.readFileSync(...))');
}

export {
    Font,
    Glyph,
    Path,
    BoundingBox,
    VariationManager,
    PaletteManager,
    PaintFormat,
    CompositeMode,
    parseColor,
    formatColor,
    pathToPoints,
    cubicToQuadratics,
    quadraticToCubic,
    convertCFF2ToTTF,
    convertTTFToCFF2,
    convertStaticCFFToTTF,
    convertStaticTTFToCFF,
    convertFontFormat,
    packPairPosFormat1Lookup,
    // Font sanitization utilities
    sanitize,
    sanitizeFontForGoogleFonts,
    sanitizeFontForExport,
    parse as _parse,
    parseBuffer as parse,
    listTables,
    load,
    loadSync
};

export { unicodeToGlyphName } from './encoding.mjs';
export { MVAR_VALUE_TAGS } from './tables/mvar.mjs';
export { normalizeAxisValue, denormalizeAxisValue, applyAvarMapping, invertAvarMapping, normalizeCoordinates, applyAvar2Mapping, itemVariationDelta, variationRegionScalar } from './variation-coordinates.mjs';
export { findDuplicateGlyphNames, postGlyphNames } from './tables/post.mjs';
export { optimizeItemVariationStore, remapVariationIndexes } from './item-variation-store.mjs';
export { encodeChainContextRules } from './context-rules.mjs';
