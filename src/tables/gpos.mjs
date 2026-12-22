// The `GPOS` table contains kerning pairs, among other things.
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos

import check from '../check.mjs';
import { Parser } from '../parse.mjs';
import table from '../table.mjs';
import featureVariationsTable from './featurevariations.mjs';

const subtableParsers = new Array(10);         // subtableParsers[0] is unused

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-1-single-adjustment-positioning-subtable
// this = Parser instance
/** @this {Parser} */
subtableParsers[1] = function parseLookup1() {
    const subtableStart = this.offset + this.relativeOffset;
    const posformat = this.parseUShort();
    if (posformat === 1) {
        const coverageOffset = this.parseOffset16();
        const valueFormat = this.parseUShort();
        return {
            posFormat: 1,
            coverage: coverageOffset > 0 ? new Parser(this.data, subtableStart + coverageOffset).parseStruct(Parser.coverage) : undefined,
            value: this.parseValueRecord(valueFormat, subtableStart)
        };
    } else if (posformat === 2) {
        const coverageOffset = this.parseOffset16();
        const valueFormat = this.parseUShort();
        const valueCount = this.parseUShort();
        const values = new Array(valueCount);
        for (let i = 0; i < valueCount; i++) {
            values[i] = this.parseValueRecord(valueFormat, subtableStart);
        }
        return {
            posFormat: 2,
            coverage: coverageOffset > 0 ? new Parser(this.data, subtableStart + coverageOffset).parseStruct(Parser.coverage) : undefined,
            values: values
        };
    }
    check.assert(false, '0x' + subtableStart.toString(16) + ': GPOS lookup type 1 format must be 1 or 2.');
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable
/** @this {Parser} */
subtableParsers[2] = function parseLookup2() {
    const subtableStart = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(posFormat === 1 || posFormat === 2, '0x' + subtableStart.toString(16) + ': GPOS lookup type 2 format must be 1 or 2.');
    const coverageOffset = this.parseOffset16();
    const coverage = coverageOffset > 0 ? new Parser(this.data, subtableStart + coverageOffset).parseStruct(Parser.coverage) : undefined;
    const valueFormat1 = this.parseUShort();
    const valueFormat2 = this.parseUShort();
    if (posFormat === 1) {
        // Adjustments for Glyph Pairs - PairPosFormat1
        // For Format 1, Device/VariationIndex offsets are relative to PairSet table
        const pairSetCount = this.parseUShort();
        const pairSetOffsets = [];
        for (let i = 0; i < pairSetCount; i++) {
            pairSetOffsets.push(this.parseOffset16());
        }
        const pairSets = [];
        for (let i = 0; i < pairSetCount; i++) {
            if (pairSetOffsets[i] === 0) {
                pairSets.push(null);
                continue;
            }
            const pairSetStart = subtableStart + pairSetOffsets[i];
            const pairSetParser = new Parser(this.data, pairSetStart);
            const pairValueCount = pairSetParser.parseUShort();
            const pairValues = [];
            for (let j = 0; j < pairValueCount; j++) {
                pairValues.push({
                    secondGlyph: pairSetParser.parseUShort(),
                    value1: pairSetParser.parseValueRecord(valueFormat1, pairSetStart),
                    value2: pairSetParser.parseValueRecord(valueFormat2, pairSetStart)
                });
            }
            pairSets.push(pairValues);
        }
        return {
            posFormat: posFormat,
            coverage: coverage,
            valueFormat1: valueFormat1,
            valueFormat2: valueFormat2,
            pairSets: pairSets
        };
    } else if (posFormat === 2) {
        // Class Pair Adjustment - PairPosFormat2
        // For Format 2, Device/VariationIndex offsets are relative to the subtable
        const classDef1Offset = this.parseOffset16();
        const classDef2Offset = this.parseOffset16();
        const classDef1 = classDef1Offset > 0 ? new Parser(this.data, subtableStart + classDef1Offset).parseStruct(Parser.classDef) : undefined;
        const classDef2 = classDef2Offset > 0 ? new Parser(this.data, subtableStart + classDef2Offset).parseStruct(Parser.classDef) : undefined;
        const class1Count = this.parseUShort();
        const class2Count = this.parseUShort();
        const classRecords = [];
        for (let i = 0; i < class1Count; i++) {
            const class2Records = [];
            for (let j = 0; j < class2Count; j++) {
                class2Records.push({
                    value1: this.parseValueRecord(valueFormat1, subtableStart),
                    value2: this.parseValueRecord(valueFormat2, subtableStart)
                });
            }
            classRecords.push(class2Records);
        }
        return {
            posFormat: posFormat,
            coverage: coverage,
            valueFormat1: valueFormat1,
            valueFormat2: valueFormat2,
            classDef1: classDef1,
            classDef2: classDef2,
            class1Count: class1Count,
            class2Count: class2Count,
            classRecords: classRecords
        };
    }
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-3-cursive-attachment-positioning-subtable
/** @this {Parser} */
subtableParsers[3] = function parseLookup3() {
    const subtableStart = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(posFormat === 1, '0x' + subtableStart.toString(16) + ': GPOS lookup type 3 format must be 1.');
    const coverage = this.parsePointer(Parser.coverage);
    const entryExitCount = this.parseUShort();
    const entryExitRecords = [];
    for (let i = 0; i < entryExitCount; i++) {
        const entryAnchorOffset = this.parseOffset16();
        const exitAnchorOffset = this.parseOffset16();
        entryExitRecords.push({
            entryAnchor: entryAnchorOffset > 0 ? new Parser(this.data, subtableStart + entryAnchorOffset).parseStruct(Parser.anchor) : undefined,
            exitAnchor: exitAnchorOffset > 0 ? new Parser(this.data, subtableStart + exitAnchorOffset).parseStruct(Parser.anchor) : undefined
        });
    }
    return { posFormat, coverage, entryExitRecords };
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-4-mark-to-base-attachment-positioning-subtable
/** @this {Parser} */
subtableParsers[4] = function parseLookup4() {
    const subtableStart = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(posFormat === 1, '0x' + subtableStart.toString(16) + ': GPOS lookup type 4 format must be 1.');
    
    const markCoverageOffset = this.parseOffset16();
    const baseCoverageOffset = this.parseOffset16();
    const markClassCount = this.parseUShort();
    const markArrayOffset = this.parseOffset16();
    const baseArrayOffset = this.parseOffset16();
    
    // Parse coverages
    const markCoverage = markCoverageOffset > 0 ? new Parser(this.data, subtableStart + markCoverageOffset).parseStruct(Parser.coverage) : undefined;
    const baseCoverage = baseCoverageOffset > 0 ? new Parser(this.data, subtableStart + baseCoverageOffset).parseStruct(Parser.coverage) : undefined;
    
    // Parse mark array
    const markArray = [];
    if (markArrayOffset > 0) {
        const markArrayParser = new Parser(this.data, subtableStart + markArrayOffset);
        const markCount = markArrayParser.parseUShort();
        for (let i = 0; i < markCount; i++) {
            const markClass = markArrayParser.parseUShort();
            const markAnchorOffset = markArrayParser.parseOffset16();
            let markAnchor;
            if (markAnchorOffset > 0) {
                const anchorParser = new Parser(this.data, subtableStart + markArrayOffset + markAnchorOffset);
                markAnchor = anchorParser.parseStruct(Parser.anchor);
            }
            markArray.push({ markClass, markAnchor });
        }
    }
    
    // Parse base array
    const baseArray = [];
    if (baseArrayOffset > 0) {
        const baseArrayParser = new Parser(this.data, subtableStart + baseArrayOffset);
        const baseCount = baseArrayParser.parseUShort();
        for (let i = 0; i < baseCount; i++) {
            const baseRecord = [];
            for (let j = 0; j < markClassCount; j++) {
                const baseAnchorOffset = baseArrayParser.parseOffset16();
                let baseAnchor;
                if (baseAnchorOffset > 0) {
                    const anchorParser = new Parser(this.data, subtableStart + baseArrayOffset + baseAnchorOffset);
                    baseAnchor = anchorParser.parseStruct(Parser.anchor);
                }
                baseRecord.push(baseAnchor);
            }
            baseArray.push(baseRecord);
        }
    }
    
    return {
        posFormat,
        markCoverage,
        baseCoverage,
        markClassCount,
        markArray,
        baseArray
    };
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-5-mark-to-ligature-attachment-positioning-subtable
/** @this {Parser} */
subtableParsers[5] = function parseLookup5() {
    const subtableStart = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(posFormat === 1, '0x' + subtableStart.toString(16) + ': GPOS lookup type 5 format must be 1.');
    
    const markCoverageOffset = this.parseOffset16();
    const ligatureCoverageOffset = this.parseOffset16();
    const markClassCount = this.parseUShort();
    const markArrayOffset = this.parseOffset16();
    const ligatureArrayOffset = this.parseOffset16();
    
    // Parse coverages
    const markCoverage = markCoverageOffset > 0 ? new Parser(this.data, subtableStart + markCoverageOffset).parseStruct(Parser.coverage) : undefined;
    const ligatureCoverage = ligatureCoverageOffset > 0 ? new Parser(this.data, subtableStart + ligatureCoverageOffset).parseStruct(Parser.coverage) : undefined;
    
    // Parse mark array (same as type 4)
    const markArray = [];
    if (markArrayOffset > 0) {
        const markArrayParser = new Parser(this.data, subtableStart + markArrayOffset);
        const markCount = markArrayParser.parseUShort();
        for (let i = 0; i < markCount; i++) {
            const markClass = markArrayParser.parseUShort();
            const markAnchorOffset = markArrayParser.parseOffset16();
            let markAnchor;
            if (markAnchorOffset > 0) {
                const anchorParser = new Parser(this.data, subtableStart + markArrayOffset + markAnchorOffset);
                markAnchor = anchorParser.parseStruct(Parser.anchor);
            }
            markArray.push({ markClass, markAnchor });
        }
    }
    
    // Parse ligature array
    const ligatureArray = [];
    if (ligatureArrayOffset > 0) {
        const ligatureArrayParser = new Parser(this.data, subtableStart + ligatureArrayOffset);
        const ligatureCount = ligatureArrayParser.parseUShort();
        for (let i = 0; i < ligatureCount; i++) {
            const ligatureAttachOffset = ligatureArrayParser.parseOffset16();
            const ligatureAttach = [];
            if (ligatureAttachOffset > 0) {
                const attachParser = new Parser(this.data, subtableStart + ligatureArrayOffset + ligatureAttachOffset);
                const componentCount = attachParser.parseUShort();
                for (let compIdx = 0; compIdx < componentCount; compIdx++) {
                    const componentRecord = [];
                    for (let j = 0; j < markClassCount; j++) {
                        const componentAnchorOffset = attachParser.parseOffset16();
                        let componentAnchor;
                        if (componentAnchorOffset > 0) {
                            const anchorParser = new Parser(this.data, subtableStart + ligatureArrayOffset + ligatureAttachOffset + componentAnchorOffset);
                            componentAnchor = anchorParser.parseStruct(Parser.anchor);
                        }
                        componentRecord.push(componentAnchor);
                    }
                    ligatureAttach.push(componentRecord);
                }
            }
            ligatureArray.push(ligatureAttach);
        }
    }
    
    return {
        posFormat,
        markCoverage,
        ligatureCoverage,
        markClassCount,
        markArray,
        ligatureArray
    };
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-6-mark-to-mark-attachment-positioning-subtable
/** @this {Parser} */
subtableParsers[6] = function parseLookup6() {
    const subtableStart = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    check.assert(posFormat === 1, '0x' + subtableStart.toString(16) + ': GPOS lookup type 6 format must be 1.');
    
    const mark1CoverageOffset = this.parseOffset16();
    const mark2CoverageOffset = this.parseOffset16();
    const markClassCount = this.parseUShort();
    const mark1ArrayOffset = this.parseOffset16();
    const mark2ArrayOffset = this.parseOffset16();
    
    // Parse coverages
    const mark1Coverage = mark1CoverageOffset > 0 ? new Parser(this.data, subtableStart + mark1CoverageOffset).parseStruct(Parser.coverage) : undefined;
    const mark2Coverage = mark2CoverageOffset > 0 ? new Parser(this.data, subtableStart + mark2CoverageOffset).parseStruct(Parser.coverage) : undefined;
    
    // Parse mark1 array
    const mark1Array = [];
    if (mark1ArrayOffset > 0) {
        const mark1ArrayParser = new Parser(this.data, subtableStart + mark1ArrayOffset);
        const mark1Count = mark1ArrayParser.parseUShort();
        for (let i = 0; i < mark1Count; i++) {
            const markClass = mark1ArrayParser.parseUShort();
            const mark1AnchorOffset = mark1ArrayParser.parseOffset16();
            let mark1Anchor;
            if (mark1AnchorOffset > 0) {
                const anchorParser = new Parser(this.data, subtableStart + mark1ArrayOffset + mark1AnchorOffset);
                mark1Anchor = anchorParser.parseStruct(Parser.anchor);
            }
            mark1Array.push({ markClass, markAnchor: mark1Anchor });
        }
    }
    
    // Parse mark2 array
    const mark2Array = [];
    if (mark2ArrayOffset > 0) {
        const mark2ArrayParser = new Parser(this.data, subtableStart + mark2ArrayOffset);
        const mark2Count = mark2ArrayParser.parseUShort();
        for (let i = 0; i < mark2Count; i++) {
            const mark2Record = [];
            for (let j = 0; j < markClassCount; j++) {
                const mark2AnchorOffset = mark2ArrayParser.parseOffset16();
                let mark2Anchor;
                if (mark2AnchorOffset > 0) {
                    const anchorParser = new Parser(this.data, subtableStart + mark2ArrayOffset + mark2AnchorOffset);
                    mark2Anchor = anchorParser.parseStruct(Parser.anchor);
                }
                mark2Record.push(mark2Anchor);
            }
            mark2Array.push(mark2Record);
        }
    }
    
    return {
        posFormat,
        mark1Coverage,
        mark2Coverage,
        markClassCount,
        mark1Array,
        mark2Array
    };
};

const lookupRecordDesc = {
    sequenceIndex: Parser.uShort,
    lookupListIndex: Parser.uShort
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-7-contextual-positioning-subtables
// Same structure as GSUB lookup type 5 (sequence context); records are `lookupRecords`.
/** @this {Parser} */
subtableParsers[7] = function parseLookup7() {
    const start = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    if (posFormat === 1) {
        return {
            posFormat,
            coverage: this.parsePointer(Parser.coverage),
            ruleSets: this.parseListOfLists(function() {
                const glyphCount = this.parseUShort();
                const posCount = this.parseUShort();
                return {
                    input: this.parseUShortList(glyphCount - 1),
                    lookupRecords: this.parseRecordList(posCount, lookupRecordDesc)
                };
            })
        };
    } else if (posFormat === 2) {
        return {
            posFormat,
            coverage: this.parsePointer(Parser.coverage),
            classDef: this.parsePointer(Parser.classDef),
            classSets: this.parseListOfLists(function() {
                const glyphCount = this.parseUShort();
                const posCount = this.parseUShort();
                return {
                    classes: this.parseUShortList(glyphCount - 1),
                    lookupRecords: this.parseRecordList(posCount, lookupRecordDesc)
                };
            })
        };
    } else if (posFormat === 3) {
        const glyphCount = this.parseUShort();
        const posCount = this.parseUShort();
        return {
            posFormat,
            coverages: this.parseList(glyphCount, Parser.pointer(Parser.coverage)),
            lookupRecords: this.parseRecordList(posCount, lookupRecordDesc)
        };
    }
    check.assert(false, '0x' + start.toString(16) + ': GPOS lookup type 7 format must be 1, 2 or 3.');
};

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-8-chained-contexts-positioning-subtable
// Same structure as GSUB lookup type 6 (chained sequence context).
/** @this {Parser} */
subtableParsers[8] = function parseLookup8() {
    const start = this.offset + this.relativeOffset;
    const posFormat = this.parseUShort();
    /** @this {Parser} */
    const parseChainRule = function() {
        return {
            backtrack: this.parseUShortList(),
            input: this.parseUShortList(this.parseShort() - 1),
            lookahead: this.parseUShortList(),
            lookupRecords: this.parseRecordList(lookupRecordDesc)
        };
    };
    if (posFormat === 1) {
        return {
            posFormat,
            coverage: this.parsePointer(Parser.coverage),
            chainRuleSets: this.parseListOfLists(parseChainRule)
        };
    } else if (posFormat === 2) {
        return {
            posFormat,
            coverage: this.parsePointer(Parser.coverage),
            backtrackClassDef: this.parsePointer(Parser.classDef),
            inputClassDef: this.parsePointer(Parser.classDef),
            lookaheadClassDef: this.parsePointer(Parser.classDef),
            chainClassSet: this.parseListOfLists(parseChainRule)
        };
    } else if (posFormat === 3) {
        return {
            posFormat,
            backtrackCoverage: this.parseList(Parser.pointer(Parser.coverage)),
            inputCoverage: this.parseList(Parser.pointer(Parser.coverage)),
            lookaheadCoverage: this.parseList(Parser.pointer(Parser.coverage)),
            lookupRecords: this.parseRecordList(lookupRecordDesc)
        };
    }
    check.assert(false, '0x' + start.toString(16) + ': GPOS lookup type 8 format must be 1, 2 or 3.');
};
// Extension Positioning subtable (lookup type 9)
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-9-extension-positioning-subtable
/** @this {Parser} */
subtableParsers[9] = function parseLookup9() {
    let posFormat;
    let extensionLookupType;
    let extensionOffset;
    try {
        posFormat = this.parseUShort();
        check.argument(posFormat === 1, 'GPOS Extension Positioning subtable identifier-format must be 1');
        extensionLookupType = this.parseUShort();
        extensionOffset = this.parseULong();
    } catch (err) {
        if (err instanceof RangeError) {
            return { error: 'GPOS extension subtable truncated' };
        }
        throw err;
    }

    const extensionStart = this.offset + extensionOffset;
    if (!subtableParsers[extensionLookupType]) {
        return { error: 'Unsupported GPOS extension lookup type ' + extensionLookupType };
    }
    if (extensionOffset === 0 || extensionStart < 0 || extensionStart >= this.data.byteLength) {
        return { error: 'Invalid GPOS extension offset ' + extensionOffset };
    }

    const extensionParser = new Parser(this.data, extensionStart);
    let extension;
    try {
        extension = subtableParsers[extensionLookupType].call(extensionParser);
    } catch (err) {
        if (err instanceof RangeError) {
            return { error: 'GPOS extension parse out of bounds' };
        }
        throw err;
    }
    return {
        posFormat: 1,
        lookupType: extensionLookupType,
        extensionLookupType: extensionLookupType,
        extension: extension
    };
};

// ---- Type definitions ----

/**
 * A GPOS value record describing positioning adjustments.
 * Each field is optional; only fields whose corresponding bit is set in valueFormat are present.
 * @typedef {object} GposValueRecord
 * @property {number} [xPlacement] - x placement adjustment
 * @property {number} [yPlacement] - y placement adjustment
 * @property {number} [xAdvance] - x advance adjustment
 * @property {number} [yAdvance] - y advance adjustment
 * @property {number} [xPlaDeviceOffset] - raw offset to x placement device table
 * @property {object} [xPlaDevice] - parsed device/variation table for x placement
 * @property {number} [yPlaDeviceOffset] - raw offset to y placement device table
 * @property {object} [yPlaDevice] - parsed device/variation table for y placement
 * @property {number} [xAdvDeviceOffset] - raw offset to x advance device table
 * @property {object} [xAdvDevice] - parsed device/variation table for x advance
 * @property {number} [yAdvDeviceOffset] - raw offset to y advance device table
 * @property {object} [yAdvDevice] - parsed device/variation table for y advance
 */

/**
 * An anchor point used for mark/base attachment.
 * @typedef {object} GposAnchor
 * @property {number} format - anchor format (1, 2, or 3)
 * @property {number} xCoordinate - x coordinate
 * @property {number} yCoordinate - y coordinate
 * @property {number} [anchorPoint] - (format 2) contour point index
 * @property {object} [xDevice] - (format 3) device/variation table for x coordinate
 * @property {object} [yDevice] - (format 3) device/variation table for y coordinate
 */

/**
 * A mark record: class index + anchor.
 * @typedef {object} GposMarkRecord
 * @property {number} markClass - mark class index
 * @property {GposAnchor|undefined} markAnchor - anchor point for the mark
 */

/**
 * A lookup record referencing another lookup to apply at a sequence position.
 * @typedef {object} GposLookupRecord
 * @property {number} sequenceIndex - index into the input sequence
 * @property {number} lookupListIndex - index into the lookup list
 */

/**
 * A single GPOS positioning subtable. Properties vary by lookup type and posFormat.
 * @typedef {object} GposSubtable
 * @property {number} [posFormat] - positioning format (1 or 2 for most lookup types)
 * @property {object} [coverage] - coverage table
 * @property {GposValueRecord} [value] - (type 1 fmt 1) single value record
 * @property {GposValueRecord[]} [values] - (type 1 fmt 2) per-glyph value records
 * @property {number} [valueFormat1] - (type 2) value format bitmask for first glyph
 * @property {number} [valueFormat2] - (type 2) value format bitmask for second glyph
 * @property {Array<Array<{secondGlyph: number, value1: GposValueRecord, value2: GposValueRecord}>|null>} [pairSets] - (type 2 fmt 1)
 * @property {object} [classDef1] - (type 2 fmt 2) class definition for first glyph
 * @property {object} [classDef2] - (type 2 fmt 2) class definition for second glyph
 * @property {number} [class1Count] - (type 2 fmt 2) number of class 1 entries
 * @property {number} [class2Count] - (type 2 fmt 2) number of class 2 entries
 * @property {Array<Array<{value1: GposValueRecord, value2: GposValueRecord}>>} [classRecords] - (type 2 fmt 2)
 * @property {Array<{entryAnchor: GposAnchor|undefined, exitAnchor: GposAnchor|undefined}>} [entryExitRecords] - (type 3)
 * @property {object} [markCoverage] - (types 4, 5, 6) mark coverage
 * @property {object} [baseCoverage] - (type 4) base coverage
 * @property {object} [ligatureCoverage] - (type 5) ligature coverage
 * @property {object} [mark1Coverage] - (type 6) first mark coverage
 * @property {object} [mark2Coverage] - (type 6) second mark coverage
 * @property {number} [markClassCount] - (types 4, 5, 6) number of mark classes
 * @property {GposMarkRecord[]} [markArray] - (types 4, 5) mark array
 * @property {GposMarkRecord[]} [mark1Array] - (type 6) first mark array
 * @property {Array<Array<GposAnchor|undefined>>} [baseArray] - (type 4) base anchors per glyph per mark class
 * @property {Array<Array<Array<GposAnchor|undefined>>>} [ligatureArray] - (type 5) ligature attach arrays
 * @property {Array<Array<GposAnchor|undefined>>} [mark2Array] - (type 6) second mark anchors
 * @property {object[]} [coverages] - (type 7 fmt 3) coverage tables
 * @property {GposLookupRecord[]} [lookupRecords] - (types 7/8 fmt 3) lookup records
 * @property {GposLookupRecord[]} [posLookupRecords] - accepted by the writer as an alias of lookupRecords
 * @property {Array<Array<{input: number[], lookupRecords: GposLookupRecord[]}>>} [ruleSets] - (type 7 fmt 1)
 * @property {object} [classDef] - (type 7 fmt 2) class definition
 * @property {Array<Array<{classes: number[], lookupRecords: GposLookupRecord[]}>>} [classSets] - (type 7 fmt 2)
 * @property {Array<Array<{backtrack: number[], input: number[], lookahead: number[], lookupRecords: GposLookupRecord[]}>>} [chainRuleSets] - (type 8 fmt 1)
 * @property {object} [backtrackClassDef] - (type 8 fmt 2)
 * @property {object} [inputClassDef] - (type 8 fmt 2)
 * @property {object} [lookaheadClassDef] - (type 8 fmt 2)
 * @property {Array<Array<{backtrack: number[], input: number[], lookahead: number[], lookupRecords: GposLookupRecord[]}>>} [chainClassSet] - (type 8 fmt 2)
 * @property {object[]} [backtrackCoverage] - (type 8 fmt 3)
 * @property {object[]} [inputCoverage] - (type 8 fmt 3)
 * @property {object[]} [lookaheadCoverage] - (type 8 fmt 3)
 * @property {number} [lookupType] - (type 9) extension: actual lookup type wrapped
 * @property {number} [extensionLookupType] - (type 9) extension: actual lookup type wrapped
 * @property {GposSubtable} [extension] - (type 9) extension: inner subtable
 * @property {string} [error] - error message if parsing failed
 */

/**
 * A single GPOS lookup table.
 * @typedef {object} GposLookupTable
 * @property {number} lookupType - lookup type (1–9)
 * @property {number} lookupFlag - lookup flags bitmask
 * @property {GposSubtable[]} subtables - list of subtables
 * @property {number} [markFilteringSet] - index into MarkGlyphSetsTable
 */

/**
 * The top-level parsed GPOS table.
 * @typedef {object} GposTable
 * @property {number} version - table version (1 or 1.1)
 * @property {import('./gsub.mjs').ScriptRecord[]} scripts - script list
 * @property {import('./gsub.mjs').FeatureRecord[]} features - feature list
 * @property {GposLookupTable[]} lookups - lookup list
 * @property {object[]} [variations] - (version 1.1) feature variations list
 */

// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos
/**
 * @param {DataView} data
 * @param {number} [start]
 * @returns {GposTable}
 */
function parseGposTable(data, start) {
    start = start || 0;
    const p = new Parser(data, start);
    const tableVersion = p.parseVersion(1);
    check.argument(tableVersion === 1 || tableVersion === 1.1, 'Unsupported GPOS table version ' + tableVersion);

    if (tableVersion === 1) {
        return {
            version: tableVersion,
            scripts: p.parseScriptList(),
            features: p.parseFeatureList(),
            lookups: p.parseLookupList(subtableParsers)
        };
    } else {
        return {
            version: tableVersion,
            scripts: p.parseScriptList(),
            features: p.parseFeatureList(),
            lookups: p.parseLookupList(subtableParsers),
            variations: p.parseFeatureVariationsList()
        };
    }

}

// GPOS Writing //////////////////////////////////////////////

const subtableMakers = new Array(10);

// Helper to create an Anchor table
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#anchor-table
function makeAnchor(anchor) {
    if (!anchor) return null;
    
    const format = anchor.format || 1;
    const fields = [
        {name: 'anchorFormat', type: 'USHORT', value: format},
        {name: 'xCoordinate', type: 'SHORT', value: anchor.xCoordinate || 0},
        {name: 'yCoordinate', type: 'SHORT', value: anchor.yCoordinate || 0}
    ];
    
    if (format === 2) {
        fields.push({name: 'anchorPoint', type: 'USHORT', value: anchor.anchorPoint || 0});
    } else if (format === 3) {
        fields.push({name: 'xDeviceTableOffset', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(anchor.xDevice)});
        fields.push({name: 'yDeviceTableOffset', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(anchor.yDevice)});
    }
    
    return new table.Table('anchorTable', fields);
}

// Helper to create a Coverage table
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#coverage-table
function makeCoverageTable(coverage) {
    if (!coverage) return null;
    
    // Use the built-in Coverage constructor which handles both format 1 and format 2
    return new table.Coverage(coverage);
}

// Helper to write inline value record fields based on valueFormat
function valueRecordFields(prefix, value, valueFormat) {
    const fields = [];
    if (valueFormat & 0x0001) fields.push({name: prefix + 'xPlacement', type: 'SHORT', value: value?.xPlacement || 0});
    if (valueFormat & 0x0002) fields.push({name: prefix + 'yPlacement', type: 'SHORT', value: value?.yPlacement || 0});
    if (valueFormat & 0x0004) fields.push({name: prefix + 'xAdvance', type: 'SHORT', value: value?.xAdvance || 0});
    if (valueFormat & 0x0008) fields.push({name: prefix + 'yAdvance', type: 'SHORT', value: value?.yAdvance || 0});
    if (valueFormat & 0x0010) fields.push({name: prefix + 'xPlaDevOff', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(value?.xPlaDevice)});
    if (valueFormat & 0x0020) fields.push({name: prefix + 'yPlaDevOff', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(value?.yPlaDevice)});
    if (valueFormat & 0x0040) fields.push({name: prefix + 'xAdvDevOff', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(value?.xAdvDevice)});
    if (valueFormat & 0x0080) fields.push({name: prefix + 'yAdvDevOff', type: 'OFFSET16', value: makeDeviceOrVariationIndexTable(value?.yAdvDevice)});
    return fields;
}

function packDeviceTableWords(device) {
    const fields = [];
    const values = device.deltaValues || [];
    const bitsPerValue = [0, 2, 4, 8][device.deltaFormat] || 2;
    const valuesPerWord = 16 / bitsPerValue;
    const mask = (1 << bitsPerValue) - 1;
    for (let i = 0; i < values.length; i += valuesPerWord) {
        let word = 0;
        for (let j = 0; j < valuesPerWord && (i + j) < values.length; j++) {
            let v = values[i + j];
            if (v < 0) v += (1 << bitsPerValue);
            word |= (v & mask) << (16 - bitsPerValue * (j + 1));
        }
        fields.push({name: 'deltaValueWord' + (i / valuesPerWord), type: 'USHORT', value: word});
    }
    return fields;
}

// https://docs.microsoft.com/en-us/typography/opentype/spec/chapter2#device-and-variationindex-tables
function makeDeviceOrVariationIndexTable(device) {
    if (!device) return null;
    if (device.type === 'variationIndex') {
        return new table.Table('variationIndexTable', [
            {name: 'deltaSetOuterIndex', type: 'USHORT', value: device.deltaSetOuterIndex || 0},
            {name: 'deltaSetInnerIndex', type: 'USHORT', value: device.deltaSetInnerIndex || 0},
            {name: 'deltaFormat', type: 'USHORT', value: device.deltaFormat || 0}
        ]);
    }
    if (device.type === 'device') {
        return new table.Table('deviceTable', [
            {name: 'startSize', type: 'USHORT', value: device.startSize || 0},
            {name: 'endSize', type: 'USHORT', value: device.endSize || 0},
            {name: 'deltaFormat', type: 'USHORT', value: device.deltaFormat || 0}
        ].concat(packDeviceTableWords(device)));
    }
    check.assert(false, 'Unsupported GPOS device table type ' + device.type + '.');
    return null;
}

function makePairSetTable(pairSet, valueFormat1, valueFormat2, pairSetIndex) {
    const fields = [
        {name: 'pairValueCount', type: 'USHORT', value: pairSet.length}
    ];
    for (let i = 0; i < pairSet.length; i++) {
        const pair = pairSet[i] || {};
        const prefix = 'pairSet' + pairSetIndex + 'Pair' + i + '_';
        fields.push({name: prefix + 'secondGlyph', type: 'USHORT', value: pair.secondGlyph || 0});
        fields.push(...valueRecordFields(prefix + 'value1_', pair.value1, valueFormat1));
        fields.push(...valueRecordFields(prefix + 'value2_', pair.value2, valueFormat2));
    }
    return new table.Table('pairSetTable', fields);
}

/** @type {Array<[number, 'xPlacement' | 'yPlacement' | 'xAdvance' | 'yAdvance']>} */
const VALUE_SCALAR_FIELDS = [[0x0001, 'xPlacement'], [0x0002, 'yPlacement'], [0x0004, 'xAdvance'], [0x0008, 'yAdvance']];
/** @type {Array<[number, 'xPlaDevice' | 'yPlaDevice' | 'xAdvDevice' | 'yAdvDevice']>} */
const VALUE_DEVICE_FIELDS = [[0x0010, 'xPlaDevice'], [0x0020, 'yPlaDevice'], [0x0040, 'xAdvDevice'], [0x0080, 'yAdvDevice']];

/**
 * The ValueFormat bits (within `mask`) of a value record that adjust anything: a
 * non-zero value or a device/variation table. A zero or absent field is no adjustment,
 * so leaving its bit out writes the same positioning in fewer bytes.
 * @param {GposValueRecord | null | undefined} value
 * @param {number} [mask]
 * @returns {number}
 */
function usedValueFormat(value, mask = 0xff) {
    if (!value) return 0;
    let format = 0;
    for (const [bit, key] of VALUE_SCALAR_FIELDS) if ((mask & bit) && Number(value[key])) format |= bit;
    for (const [bit, key] of VALUE_DEVICE_FIELDS) if ((mask & bit) && value[key]) format |= bit;
    return format;
}

/**
 * Bytes of a value record written with `valueFormat` (device tables are separate objects).
 * @param {number} valueFormat
 * @returns {number}
 */
function valueRecordSize(valueFormat) {
    let size = 0;
    for (let bit = 1; bit <= 0x80; bit <<= 1) if (valueFormat & bit) size += 2;
    return size;
}

/**
 * @param {Record<string, unknown>} coverage
 * @param {GposValueRecord | null | undefined} value
 * @returns {object}
 */
function makeSinglePosFormat1(coverage, value) {
    const valueFormat = usedValueFormat(value);
    return new table.Table('singlePosFormat1', [
        {name: 'posFormat', type: 'USHORT', value: 1},
        {name: 'coverage', type: 'TABLE', value: new table.Coverage(coverage)},
        {name: 'valueFormat', type: 'USHORT', value: valueFormat}
    ].concat(valueRecordFields('v_', value, valueFormat)));
}

// Lookup Type 1: Single Adjustment Positioning
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-1-single-adjustment-positioning-subtable
// Written with the smallest ValueFormat that keeps every adjustment, and as format 1
// when every covered glyph has the same adjustment.
subtableMakers[1] = function makeLookup1(subtable) {
    if (subtable.posFormat === 1) {
        // Format 1: single value record applied to all glyphs in coverage
        return makeSinglePosFormat1(subtable.coverage, subtable.value);
    } else if (subtable.posFormat === 2) {
        // Format 2: per-glyph value records
        const values = subtable.values || [];
        let valueFormat = 0;
        for (const v of values) {
            valueFormat |= usedValueFormat(v);
        }
        const glyphs = table.coverageGlyphs(subtable.coverage);
        if (glyphs && glyphs.length > 0 && glyphs.length === values.length) {
            const first = singlePosValueKey(values[0], valueFormat);
            if (values.every((value) => singlePosValueKey(value, valueFormat) === first)) {
                return makeSinglePosFormat1(subtable.coverage, values[0]);
            }
        }
        const vFields = [];
        for (let i = 0; i < values.length; i++) {
            vFields.push(...valueRecordFields('v' + i + '_', values[i], valueFormat));
        }
        return new table.Table('singlePosFormat2', [
            {name: 'posFormat', type: 'USHORT', value: 2},
            {name: 'coverage', type: 'TABLE', value: new table.Coverage(subtable.coverage)},
            {name: 'valueFormat', type: 'USHORT', value: valueFormat},
            {name: 'valueCount', type: 'USHORT', value: values.length}
        ].concat(vFields));
    }
    check.assert(false, 'GPOS lookup type 1 posFormat must be 1 or 2.');
};

/**
 * @param {GposValueRecord | null | undefined} value
 * @param {number} valueFormat
 * @returns {string}
 */
function singlePosValueKey(value, valueFormat) {
    return pairPosStableSignature(pairPosEffectiveValue(value, valueFormat));
}

/**
 * Bytes a coverage of these sorted glyphs takes (in its smaller format).
 * @param {number[]} glyphs
 * @returns {number}
 */
function coverageSize(glyphs) {
    return 4 + Math.min(2 * glyphs.length, 6 * table.coverageRanges(glyphs).length);
}

/**
 * Bytes a SinglePos subtable for these glyphs and values takes, with its offset (and
 * extension header) in the lookup.
 * @param {number[]} glyphs
 * @param {GposValueRecord[]} values
 * @param {number} overhead
 * @returns {number}
 */
function singlePosSubtableSize(glyphs, values, overhead) {
    let valueFormat = 0;
    for (const value of values) valueFormat |= usedValueFormat(value);
    const first = values.length ? singlePosValueKey(values[0], valueFormat) : '';
    const uniform = values.every((value) => singlePosValueKey(value, valueFormat) === first);
    const records = uniform ? 1 : values.length;
    return overhead + (uniform ? 6 : 8) + records * valueRecordSize(valueFormat) + coverageSize(glyphs);
}

/**
 * Re-split the subtables of a SinglePos lookup by size, as fontTools' builder does:
 * glyphs that share one adjustment go to a format 1 subtable where that is smaller,
 * the rest to one format 2 subtable. A glyph keeps the adjustment of the first
 * subtable covering it, and the new subtables are disjoint, so positioning is the
 * same. Subtables are unchanged when a coverage cannot be read or nothing is gained.
 * @param {GposSubtable[]} subtables - SinglePos subtables
 * @param {number} overhead - bytes each subtable costs in its lookup (offset, extension)
 * @returns {GposSubtable[]}
 */
function compactSinglePosSubtables(subtables, overhead) {
    /** @type {Map<number, GposValueRecord>} */
    const mapping = new Map();
    let originalSize = 0;
    for (const subtable of subtables) {
        const glyphs = table.coverageGlyphs(subtable?.coverage);
        if (!glyphs) return subtables;
        let values;
        if (subtable.posFormat === 1) values = glyphs.map(() => subtable.value);
        else if (subtable.posFormat === 2 && (subtable.values || []).length === glyphs.length) values = subtable.values;
        else return subtables;
        originalSize += singlePosSubtableSize(glyphs, values, overhead);
        for (let i = 0; i < glyphs.length; i++) if (!mapping.has(glyphs[i])) mapping.set(glyphs[i], values[i]);
    }
    if (mapping.size === 0) return subtables;
    /** @type {Map<string, {value: GposValueRecord, glyphs: number[]}>} */
    const groups = new Map();
    for (const glyph of [...mapping.keys()].sort((a, b) => a - b)) {
        const value = /** @type {GposValueRecord} */ (mapping.get(glyph));
        const key = singlePosValueKey(value, 0xff);
        const group = groups.get(key) || { value, glyphs: [] };
        group.glyphs.push(glyph);
        groups.set(key, group);
    }
    /** @param {Set<number>} glyphSet */
    const restSize = (glyphSet) => {
        if (glyphSet.size === 0) return 0;
        const glyphs = [...glyphSet].sort((a, b) => a - b);
        return singlePosSubtableSize(glyphs, glyphs.map((glyph) => /** @type {GposValueRecord} */ (mapping.get(glyph))), overhead);
    };
    let rest = new Set(mapping.keys());
    let restBytes = restSize(rest);
    let total = restBytes;
    /** @type {GposSubtable[]} */
    const result = [];
    for (const group of [...groups.values()].sort((a, b) => b.glyphs.length - a.glyphs.length)) {
        if (group.glyphs.length === rest.size) break;
        const without = new Set(rest);
        for (const glyph of group.glyphs) without.delete(glyph);
        const withoutBytes = restSize(without);
        const split = total - restBytes + withoutBytes + singlePosSubtableSize(group.glyphs, [group.value], overhead);
        if (split < total) {
            result.push({ posFormat: 1, coverage: { format: 1, glyphs: group.glyphs }, value: group.value });
            rest = without;
            restBytes = withoutBytes;
            total = split;
        }
    }
    if (rest.size > 0) {
        const glyphs = [...rest].sort((a, b) => a - b);
        result.push({ posFormat: 2, coverage: { format: 1, glyphs }, values: glyphs.map((glyph) => /** @type {GposValueRecord} */ (mapping.get(glyph))) });
    }
    return total < originalSize ? result : subtables;
}

/**
 * The lookup with its SinglePos subtables re-split by size (see compactSinglePosSubtables);
 * extension-wrapped SinglePos subtables stay wrapped.
 * @param {GposLookupTable} lookup
 * @returns {GposLookupTable}
 */
function compactSinglePosLookup(lookup) {
    const subtables = lookup?.subtables || [];
    if (lookup?.lookupType === 1 && subtables.length > 0) {
        const compacted = compactSinglePosSubtables(subtables, 2);
        return compacted === subtables ? lookup : { ...lookup, subtables: compacted };
    }
    if (lookup?.lookupType === 9 && subtables.length > 0 && subtables.every((subtable) =>
        subtable?.posFormat === 1 && subtable.extensionLookupType === 1 && subtable.extension)) {
        const inner = subtables.map((subtable) => /** @type {GposSubtable} */ (subtable.extension));
        const compacted = compactSinglePosSubtables(inner, 10);
        if (compacted === inner) return lookup;
        return { ...lookup, subtables: compacted.map((extension) => ({ posFormat: 1, extensionLookupType: 1, extension })) };
    }
    return lookup;
}

// Lookup Type 2: Pair Adjustment Positioning (Kerning)
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable
subtableMakers[2] = function makeLookup2(subtable) {
    check.assert(subtable.posFormat === 1 || subtable.posFormat === 2,
        'Lookup type 2 posFormat must be 1 or 2.');

    const [valueFormat1, valueFormat2] = pairPosValueFormats(subtable);
    if (subtable.posFormat === 1) {
        const pairSets = subtable.pairSets || [];
        const fields = [
            {name: 'posFormat', type: 'USHORT', value: 1},
            {name: 'coverage', type: 'TABLE', value: new table.Coverage(subtable.coverage), appendPhase: 1},
            {name: 'valueFormat1', type: 'USHORT', value: valueFormat1},
            {name: 'valueFormat2', type: 'USHORT', value: valueFormat2},
            {name: 'pairSetCount', type: 'USHORT', value: pairSets.length}
        ];
        for (let i = 0; i < pairSets.length; i++) {
            fields.push({
                name: 'pairSet' + i,
                type: 'TABLE',
                value: pairSets[i] ? makePairSetTable(pairSets[i], valueFormat1, valueFormat2, i) : null
            });
        }
        return new table.Table('pairPosFormat1', fields);
    } else {
        const class1Count = subtable.class1Count || 0;
        const class2Count = subtable.class2Count || 0;
        const classRecords = subtable.classRecords || [];
        const fields = [
            {name: 'posFormat', type: 'USHORT', value: 2},
            {name: 'coverage', type: 'TABLE', value: new table.Coverage(subtable.coverage)},
            {name: 'valueFormat1', type: 'USHORT', value: valueFormat1},
            {name: 'valueFormat2', type: 'USHORT', value: valueFormat2},
            {name: 'classDef1', type: 'TABLE', value: subtable.classDef1 ? new table.ClassDef(subtable.classDef1) : null},
            {name: 'classDef2', type: 'TABLE', value: subtable.classDef2 ? new table.ClassDef(subtable.classDef2) : null},
            {name: 'class1Count', type: 'USHORT', value: class1Count},
            {name: 'class2Count', type: 'USHORT', value: class2Count}
        ];
        for (let i = 0; i < class1Count; i++) {
            const class2Records = classRecords[i] || [];
            for (let j = 0; j < class2Count; j++) {
                const record = class2Records[j] || {};
                const prefix = 'class1_' + i + '_class2_' + j + '_';
                fields.push(...valueRecordFields(prefix + 'value1_', record.value1, valueFormat1));
                fields.push(...valueRecordFields(prefix + 'value2_', record.value2, valueFormat2));
            }
        }
        return new table.Table('pairPosFormat2', fields);
    }
};

/**
 * The smallest ValueFormats that keep every adjustment of a PairPos subtable. A
 * non-zero valueFormat2 keeps one bit even when no second value adjusts anything:
 * shaping engines treat the second glyph of a pair as consumed exactly when
 * valueFormat2 is non-zero, so it may not become zero.
 * @param {GposSubtable} subtable
 * @returns {[number, number]}
 */
function pairPosValueFormats(subtable) {
    const given1 = subtable.valueFormat1 || 0;
    const given2 = subtable.valueFormat2 || 0;
    let used1 = 0;
    let used2 = 0;
    /** @param {{value1?: GposValueRecord | null, value2?: GposValueRecord | null} | null | undefined} record */
    const add = (record) => {
        used1 |= usedValueFormat(record?.value1, given1);
        used2 |= usedValueFormat(record?.value2, given2);
    };
    if (subtable.posFormat === 1) {
        for (const pairSet of subtable.pairSets || []) for (const record of pairSet || []) add(record);
    } else {
        for (const row of subtable.classRecords || []) for (const record of row || []) add(record);
    }
    if (given2 && !used2) used2 = given2 & -given2;
    return [used1, used2];
}

function pairPosCoverageGlyphs(coverage) {
    if (coverage?.format === 1) return [...(coverage.glyphs || [])];
    if (coverage?.format !== 2) return null;
    const glyphs = [];
    for (const range of coverage.ranges || []) {
        const coverageIndex = range.index ?? range.startCoverageIndex ?? 0;
        for (let glyph = range.start; glyph <= range.end; glyph++) {
            glyphs[coverageIndex + glyph - range.start] = glyph;
        }
    }
    return glyphs.every(Number.isInteger) ? glyphs : null;
}

function pairPosStableSignature(value) {
    if (value === null || value === undefined) return 'null';
    if (Array.isArray(value)) return `[${value.map(pairPosStableSignature).join(',')}]`;
    if (typeof value === 'object') {
        return `{${Object.keys(value).sort().map(key =>
            `${JSON.stringify(key)}:${pairPosStableSignature(value[key])}`
        ).join(',')}}`;
    }
    return JSON.stringify(value);
}

/** @param {GposValueRecord | null | undefined} value @param {number} valueFormat */
function pairPosEffectiveValue(value, valueFormat) {
    /** @type {Record<string, unknown>} */
    const result = {};
    /** @type {Array<[number, 'xPlacement' | 'yPlacement' | 'xAdvance' | 'yAdvance']>} */
    const scalarFields = [
        [0x0001, 'xPlacement'], [0x0002, 'yPlacement'],
        [0x0004, 'xAdvance'], [0x0008, 'yAdvance']
    ];
    /** @type {Array<[number, 'xPlaDevice' | 'yPlaDevice' | 'xAdvDevice' | 'yAdvDevice']>} */
    const deviceFields = [
        [0x0010, 'xPlaDevice'], [0x0020, 'yPlaDevice'],
        [0x0040, 'xAdvDevice'], [0x0080, 'yAdvDevice']
    ];
    for (const [bit, key] of scalarFields) {
        if (valueFormat & bit) result[key] = Number(value?.[key]) || 0;
    }
    for (const [bit, key] of deviceFields) {
        if (valueFormat & bit) result[key] = value?.[key] || null;
    }
    return result;
}

function pairPosAdjustmentSignature(record, valueFormat1, valueFormat2) {
    // Without device tables an adjustment is its numbers.
    if (!((valueFormat1 | valueFormat2) & 0x00f0)) {
        const numbers = (/** @type {GposValueRecord | null | undefined} */ value, /** @type {number} */ valueFormat) =>
            `${valueFormat & 0x0001 && (Number(value?.xPlacement) || 0)},${valueFormat & 0x0002 && (Number(value?.yPlacement) || 0)},${
                valueFormat & 0x0004 && (Number(value?.xAdvance) || 0)},${valueFormat & 0x0008 && (Number(value?.yAdvance) || 0)}`;
        return `${numbers(record?.value1, valueFormat1)};${numbers(record?.value2, valueFormat2)}`;
    }
    return pairPosStableSignature([
        pairPosEffectiveValue(record?.value1, valueFormat1),
        pairPosEffectiveValue(record?.value2, valueFormat2)
    ]);
}

function pairPosClassDefRanges(assignments) {
    const entries = [...assignments.entries()].sort((left, right) => left[0] - right[0]);
    const ranges = [];
    for (const [glyph, classId] of entries) {
        const previous = ranges[ranges.length - 1];
        if (previous && previous.end === glyph - 1 && previous.classId === classId) {
            previous.end = glyph;
        } else {
            ranges.push({ start: glyph, end: glyph, classId });
        }
    }
    return ranges;
}

/**
 * Losslessly replace a PairPos format-1 lookup with a smaller format-2 class
 * lookup when its complete explicit-pair matrix contains equivalent rows and
 * columns. The input subtables must have disjoint first-glyph coverage so the
 * format-2 class-0 record cannot change subtable fallthrough behavior.
 *
 * All ValueRecords, including Device and VariationIndex tables, remain normal
 * structured GPOS data. Unsafe, larger, or over-sized results are not used.
 *
 * @param {GposLookupTable} lookup
 * @param {{maxSubtableSize?: number}} [options]
 * @returns {GposLookupTable}
 */
function packPairPosFormat1Lookup(lookup, options = {}) {
    if (lookup?.lookupType !== 2 || !(lookup.subtables || []).length ||
        lookup.subtables.some(subtable => subtable?.posFormat !== 1)) return lookup;

    const rows = new Map();
    let valueFormat1 = 0;
    let valueFormat2 = 0;
    for (const subtable of lookup.subtables) {
        const coverageGlyphs = pairPosCoverageGlyphs(subtable.coverage);
        const pairSets = subtable.pairSets || [];
        if (!coverageGlyphs || coverageGlyphs.length !== pairSets.length) return lookup;
        valueFormat1 |= subtable.valueFormat1 || 0;
        valueFormat2 |= subtable.valueFormat2 || 0;
        for (let index = 0; index < coverageGlyphs.length; index++) {
            const firstGlyph = coverageGlyphs[index];
            if (rows.has(firstGlyph)) return lookup;
            const row = new Map();
            for (const record of pairSets[index] || []) {
                if (!record || !Number.isInteger(record.secondGlyph) || row.has(record.secondGlyph)) return lookup;
                row.set(record.secondGlyph, record);
            }
            rows.set(firstGlyph, row);
        }
    }
    if (rows.size < 2) return lookup;

    // Intern each distinct effective adjustment as a small id (0 = no
    // adjustment), so rows and columns compare as sparse id lists instead of
    // dense matrices of stringified ValueRecords.
    const zeroSignature = pairPosAdjustmentSignature(null, valueFormat1, valueFormat2);
    const signatureIds = new Map([[zeroSignature, 0]]);
    const recordIds = new Map();
    const adjustmentId = (record) => {
        if (!record) return 0;
        let id = recordIds.get(record);
        if (id !== undefined) return id;
        const signature = pairPosAdjustmentSignature(record, valueFormat1, valueFormat2);
        id = signatureIds.get(signature);
        if (id === undefined) {
            id = signatureIds.size;
            signatureIds.set(signature, id);
        }
        recordIds.set(record, id);
        return id;
    };
    const rightGlyphSet = new Set();
    for (const row of rows.values()) {
        for (const [secondGlyph, record] of row) {
            if (adjustmentId(record) !== 0) rightGlyphSet.add(secondGlyph);
        }
    }
    const rightGlyphs = [...rightGlyphSet].sort((left, right) => left - right);
    if (!rightGlyphs.length) return lookup;

    const rowClassesBySignature = new Map();
    for (const [firstGlyph, row] of rows) {
        const signature = [...row]
            .filter(([secondGlyph, record]) => rightGlyphSet.has(secondGlyph) && adjustmentId(record) !== 0)
            .sort((left, right) => left[0] - right[0])
            .map(([secondGlyph, record]) => `${secondGlyph}:${adjustmentId(record)}`)
            .join(',');
        const rowClass = rowClassesBySignature.get(signature) || { glyphs: [], row };
        rowClass.glyphs.push(firstGlyph);
        rowClassesBySignature.set(signature, rowClass);
    }
    const rowClasses = [...rowClassesBySignature.values()];

    const columnSignatures = new Map(rightGlyphs.map(secondGlyph => [secondGlyph, '']));
    for (let index = 0; index < rowClasses.length; index++) {
        for (const [secondGlyph, record] of rowClasses[index].row) {
            const id = adjustmentId(record);
            if (id !== 0 && rightGlyphSet.has(secondGlyph)) {
                columnSignatures.set(secondGlyph, `${columnSignatures.get(secondGlyph)}${index}:${id},`);
            }
        }
    }
    const columnClassesBySignature = new Map();
    for (const secondGlyph of rightGlyphs) {
        const signature = columnSignatures.get(secondGlyph);
        const columnClass = columnClassesBySignature.get(signature) || { glyphs: [], secondGlyph };
        columnClass.glyphs.push(secondGlyph);
        columnClassesBySignature.set(signature, columnClass);
    }
    const columnClasses = [...columnClassesBySignature.values()];

    const classDef1Assignments = new Map();
    for (let index = 0; index < rowClasses.length; index++) {
        const rowClass = rowClasses[index];
        for (const glyph of rowClass.glyphs) classDef1Assignments.set(glyph, index + 1);
    }
    const classDef2Assignments = new Map();
    for (let index = 0; index < columnClasses.length; index++) {
        const columnClass = columnClasses[index];
        for (const glyph of columnClass.glyphs) classDef2Assignments.set(glyph, index + 1);
    }
    const classRecords = Array.from({ length: rowClasses.length + 1 }, (_, class1) =>
        Array.from({ length: columnClasses.length + 1 }, (_, class2) => {
            if (class1 === 0 || class2 === 0) return { value1: null, value2: null };
            const record = rowClasses[class1 - 1].row.get(columnClasses[class2 - 1].secondGlyph);
            return { value1: record?.value1 || null, value2: record?.value2 || null };
        })
    );
    const packedSubtable = {
        posFormat: 2,
        coverage: { format: 1, glyphs: [...rows.keys()].sort((left, right) => left - right) },
        valueFormat1,
        valueFormat2,
        classDef1: { format: 2, ranges: pairPosClassDefRanges(classDef1Assignments) },
        classDef2: { format: 2, ranges: pairPosClassDefRanges(classDef2Assignments) },
        class1Count: rowClasses.length + 1,
        class2Count: columnClasses.length + 1,
        classRecords
    };
    const maxSubtableSize = options.maxSubtableSize || 60000;
    let packedSize;
    try {
        packedSize = subtableMakers[2](packedSubtable).sizeOf();
    } catch (error) {
        if (/offset .* exceeds 65535/.test(String(error?.message))) return lookup;
        throw error;
    }
    if (packedSize > maxSubtableSize) return lookup;
    // The original holds at least the records of each distinct PairSet of each subtable. Mostly
    // that alone is larger, and the tables need not be built to be measured.
    let leastOriginalSize = 0;
    for (const subtable of lookup.subtables) {
        const recordSize = pairPosValueFormats(subtable).reduce((sum, format) => sum + valueRecordSize(format), 2);
        const counted = new Set();
        for (const glyph of pairPosCoverageGlyphs(subtable.coverage) || []) {
            const rowClass = classDef1Assignments.get(glyph);
            if (counted.has(rowClass)) continue;
            counted.add(rowClass);
            leastOriginalSize += 2 + rows.get(glyph).size * recordSize;
        }
    }
    if (packedSize < leastOriginalSize) return { ...lookup, subtables: [packedSubtable] };
    const originalSize = lookup.subtables.reduce((sum, subtable) =>
        sum + subtableMakers[2](subtable).sizeOf(), 0);
    if (packedSize >= originalSize) return lookup;
    return { ...lookup, subtables: [packedSubtable] };
}

// Lookup Type 3: Cursive Attachment Positioning
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-3-cursive-attachment-positioning-subtable
// Anchor offsets are first-class offset fields (null for a missing anchor).
subtableMakers[3] = function makeLookup3(subtable) {
    check.assert(subtable.posFormat === 1, 'Lookup type 3 posFormat must be 1.');
    const records = subtable.entryExitRecords || [];
    /** @type {Array<{name: string, type: string, value?: unknown}>} */
    const fields = [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        { name: 'coverage', type: 'OFFSET16', value: makeCoverageTable(subtable.coverage) },
        { name: 'entryExitCount', type: 'USHORT', value: records.length }
    ];
    for (let i = 0; i < records.length; i++) {
        fields.push(
            { name: 'entryAnchor' + i, type: 'OFFSET16', value: makeAnchor(records[i]?.entryAnchor) },
            { name: 'exitAnchor' + i, type: 'OFFSET16', value: makeAnchor(records[i]?.exitAnchor) }
        );
    }
    return new table.Table('cursivePosTable', fields);
};

// Lookup Type 4: Mark-to-Base Attachment Positioning
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-4-mark-to-base-attachment-positioning-subtable
subtableMakers[4] = function makeLookup4(subtable) {
    if (!subtable || !subtable.posFormat) {
        return new table.Table('markToBaseTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 }
        ]);
    }
    
    check.assert(subtable.posFormat === 1, 'Lookup type 4 posFormat must be 1.');
    
    const markClassCount = subtable.markClassCount || 1;
    
    // Build MarkArray subtable
    const markArrayFields = [
        { name: 'markCount', type: 'USHORT', value: subtable.markArray?.length || 0 }
    ];
    if (subtable.markArray) {
        for (let i = 0; i < subtable.markArray.length; i++) {
            const rec = subtable.markArray[i];
            markArrayFields.push(
                { name: 'markClass_' + i, type: 'USHORT', value: rec.markClass || 0 },
                { name: 'markAnchor_' + i, type: 'TABLE', value: makeAnchor(rec.markAnchor) }
            );
        }
    }
    const markArrayTable = new table.Table('markArray', markArrayFields);
    
    // Build BaseArray subtable
    const baseArrayFields = [
        { name: 'baseCount', type: 'USHORT', value: subtable.baseArray?.length || 0 }
    ];
    if (subtable.baseArray) {
        for (let i = 0; i < subtable.baseArray.length; i++) {
            const baseRecord = subtable.baseArray[i];
            for (let c = 0; c < markClassCount; c++) {
                const anchor = baseRecord ? baseRecord[c] : null;
                baseArrayFields.push(
                    { name: 'baseAnchor_' + i + '_' + c, type: 'TABLE', value: makeAnchor(anchor) }
                );
            }
        }
    }
    const baseArrayTable = new table.Table('baseArray', baseArrayFields);
    
    return new table.Table('markToBaseTable', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        { name: 'markCoverage', type: 'TABLE', value: new table.Coverage(subtable.markCoverage) },
        { name: 'baseCoverage', type: 'TABLE', value: new table.Coverage(subtable.baseCoverage) },
        { name: 'markClassCount', type: 'USHORT', value: markClassCount },
        { name: 'markArray', type: 'TABLE', value: markArrayTable },
        { name: 'baseArray', type: 'TABLE', value: baseArrayTable }
    ]);
};
subtableMakers[5] = function makeLookup5(subtable) {
    if (!subtable || !subtable.posFormat) {
        return new table.Table('markToLigatureTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 }
        ]);
    }

    check.assert(subtable.posFormat === 1, 'Lookup type 5 posFormat must be 1.');

    const markClassCount = subtable.markClassCount || 1;

    // Build MarkArray subtable (identical to type 4)
    const markArrayFields = [
        { name: 'markCount', type: 'USHORT', value: subtable.markArray?.length || 0 }
    ];
    if (subtable.markArray) {
        for (let i = 0; i < subtable.markArray.length; i++) {
            const rec = subtable.markArray[i];
            markArrayFields.push(
                { name: 'markClass_' + i, type: 'USHORT', value: rec.markClass || 0 },
                { name: 'markAnchor_' + i, type: 'TABLE', value: makeAnchor(rec.markAnchor) }
            );
        }
    }
    const markArrayTable = new table.Table('markArray', markArrayFields);

    // Build LigatureArray subtable
    // LigatureArray → LigatureAttach[] → ComponentRecord[] → anchor[markClassCount]
    const ligatureAttachTables = [];
    if (subtable.ligatureArray) {
        for (let i = 0; i < subtable.ligatureArray.length; i++) {
            const components = subtable.ligatureArray[i]; // array of ComponentRecords
            const attachFields = [
                { name: 'componentCount', type: 'USHORT', value: components?.length || 0 }
            ];
            if (components) {
                for (let compIdx = 0; compIdx < components.length; compIdx++) {
                    const componentRecord = components[compIdx]; // array of markClassCount anchors
                    for (let c = 0; c < markClassCount; c++) {
                        const anchor = componentRecord ? componentRecord[c] : null;
                        attachFields.push(
                            { name: 'anchor_' + i + '_' + compIdx + '_' + c, type: 'TABLE', value: makeAnchor(anchor) }
                        );
                    }
                }
            }
            ligatureAttachTables.push(new table.Table('ligatureAttach_' + i, attachFields));
        }
    }

    /** @type {Array<{name: string, type: string, value: unknown}>} */
    const ligatureArrayFields = [
        { name: 'ligatureCount', type: 'USHORT', value: ligatureAttachTables.length }
    ];
    for (let i = 0; i < ligatureAttachTables.length; i++) {
        ligatureArrayFields.push(
            { name: 'ligatureAttach_' + i, type: 'TABLE', value: ligatureAttachTables[i] }
        );
    }
    const ligatureArrayTable = new table.Table('ligatureArray', ligatureArrayFields);

    return new table.Table('markToLigatureTable', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        { name: 'markCoverage', type: 'TABLE', value: new table.Coverage(subtable.markCoverage) },
        { name: 'ligatureCoverage', type: 'TABLE', value: new table.Coverage(subtable.ligatureCoverage) },
        { name: 'markClassCount', type: 'USHORT', value: markClassCount },
        { name: 'markArray', type: 'TABLE', value: markArrayTable },
        { name: 'ligatureArray', type: 'TABLE', value: ligatureArrayTable }
    ]);
};

// Lookup Type 6: Mark-to-Mark Attachment Positioning
subtableMakers[6] = function makeLookup6(subtable) {
    check.assert(subtable.posFormat === 1, 'Lookup type 6 posFormat must be 1.');
    
    const markClassCount = subtable.markClassCount || 1;
    
    // Build Mark1Array subtable
    const mark1ArrayFields = [
        { name: 'mark1Count', type: 'USHORT', value: subtable.mark1Array?.length || 0 }
    ];
    if (subtable.mark1Array) {
        for (let i = 0; i < subtable.mark1Array.length; i++) {
            const rec = subtable.mark1Array[i];
            mark1ArrayFields.push(
                { name: 'markClass_' + i, type: 'USHORT', value: rec.markClass || 0 },
                { name: 'mark1Anchor_' + i, type: 'TABLE', value: makeAnchor(rec.markAnchor) }
            );
        }
    }
    const mark1ArrayTable = new table.Table('mark1Array', mark1ArrayFields);
    
    // Build Mark2Array subtable
    const mark2ArrayFields = [
        { name: 'mark2Count', type: 'USHORT', value: subtable.mark2Array?.length || 0 }
    ];
    if (subtable.mark2Array) {
        for (let i = 0; i < subtable.mark2Array.length; i++) {
            const mark2Record = subtable.mark2Array[i];
            for (let c = 0; c < markClassCount; c++) {
                const anchor = mark2Record[c];
                mark2ArrayFields.push(
                    { name: 'mark2Anchor_' + i + '_' + c, type: 'TABLE', value: makeAnchor(anchor) }
                );
            }
        }
    }
    const mark2ArrayTable = new table.Table('mark2Array', mark2ArrayFields);
    
    return new table.Table('markToMarkTable', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        { name: 'mark1Coverage', type: 'TABLE', value: new table.Coverage(subtable.mark1Coverage) },
        { name: 'mark2Coverage', type: 'TABLE', value: new table.Coverage(subtable.mark2Coverage) },
        { name: 'markClassCount', type: 'USHORT', value: markClassCount },
        { name: 'mark1Array', type: 'TABLE', value: mark1ArrayTable },
        { name: 'mark2Array', type: 'TABLE', value: mark2ArrayTable }
    ]);
};

/**
 * Positioning lookup records of a sequence/chained rule (`lookupRecords`, or the
 * older `posLookupRecords` spelling).
 * @param {{lookupRecords?: GposLookupRecord[], posLookupRecords?: GposLookupRecord[]}} rule
 * @returns {GposLookupRecord[]}
 */
function posLookupRecordsOf(rule) {
    return rule?.lookupRecords || rule?.posLookupRecords || [];
}

/**
 * @param {GposLookupRecord[]} records
 * @returns {Array<{name: string, type: string, value: number}>}
 */
function posLookupRecordFields(records) {
    const fields = [];
    for (let i = 0; i < records.length; i++) {
        fields.push(
            { name: 'sequenceIndex' + i, type: 'USHORT', value: records[i].sequenceIndex },
            { name: 'lookupListIndex' + i, type: 'USHORT', value: records[i].lookupListIndex }
        );
    }
    return fields;
}

/**
 * @param {string} name
 * @param {number[]} values
 * @returns {Array<{name: string, type: string, value: number}>}
 */
function ushortFields(name, values) {
    return (values || []).map((value, i) => ({ name: name + i, type: 'USHORT', value }));
}

/**
 * Count-prefixed offset16 list of rule sets, each a count-prefixed offset16
 * list of rules. A missing set keeps a null (0) offset.
 * @param {string} name
 * @param {Array<Array<object>|null|undefined>} sets
 * @param {(rule: object) => object} makeRule
 * @returns {Array<{name: string, type: string, value?: unknown}>}
 */
function ruleSetListFields(name, sets, makeRule) {
    const list = sets || [];
    /** @type {Array<{name: string, type: string, value?: unknown}>} */
    const fields = [{ name: name + 'Count', type: 'USHORT', value: list.length }];
    for (let i = 0; i < list.length; i++) {
        const set = list[i];
        /** @type {Array<{name: string, type: string, value?: unknown}>} */
        const setFields = [{ name: 'ruleCount', type: 'USHORT', value: set ? set.length : 0 }];
        if (set) {
            for (let r = 0; r < set.length; r++) {
                setFields.push({ name: 'rule' + r, type: 'OFFSET16', value: makeRule(set[r]) });
            }
        }
        fields.push({ name: name + i, type: 'OFFSET16', value: set ? new table.Table(name + 'Table', setFields) : null });
    }
    return fields;
}

/**
 * Count-prefixed list of coverage offsets.
 * @param {string} name
 * @param {object[]} coverages
 * @returns {Array<{name: string, type: string, value?: unknown}>}
 */
function coverageListFields(name, coverages) {
    const list = coverages || [];
    /** @type {Array<{name: string, type: string, value?: unknown}>} */
    const fields = [{ name: name + 'Count', type: 'USHORT', value: list.length }];
    for (let i = 0; i < list.length; i++) {
        fields.push({ name: name + i, type: 'OFFSET16', value: makeCoverageTable(list[i]) });
    }
    return fields;
}

/**
 * @param {number[]} sequence - input sequence after the first glyph (glyph ids or classes)
 * @param {GposLookupRecord[]} records
 * @returns {object}
 */
function makePosSequenceRule(sequence, records) {
    return new table.Table('posRule', [
        { name: 'glyphCount', type: 'USHORT', value: sequence.length + 1 },
        { name: 'posCount', type: 'USHORT', value: records.length },
        ...ushortFields('input', sequence),
        ...posLookupRecordFields(records)
    ]);
}

// Lookup Type 7: Contextual Positioning (sequence context)
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-7-contextual-positioning-subtables
subtableMakers[7] = function makeLookup7(subtable) {
    if (subtable.posFormat === 1) {
        return new table.Table('contextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 },
            { name: 'coverage', type: 'OFFSET16', value: makeCoverageTable(subtable.coverage) },
            ...ruleSetListFields('posRuleSet', subtable.ruleSets, (rule) =>
                makePosSequenceRule(rule.input || [], posLookupRecordsOf(rule)))
        ]);
    } else if (subtable.posFormat === 2) {
        return new table.Table('contextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 2 },
            { name: 'coverage', type: 'OFFSET16', value: makeCoverageTable(subtable.coverage) },
            { name: 'classDef', type: 'OFFSET16', value: subtable.classDef ? new table.ClassDef(subtable.classDef) : null },
            ...ruleSetListFields('posClassSet', subtable.classSets, (rule) =>
                makePosSequenceRule(rule.classes || [], posLookupRecordsOf(rule)))
        ]);
    } else if (subtable.posFormat === 3) {
        const coverages = subtable.coverages || [];
        const records = posLookupRecordsOf(subtable);
        return new table.Table('contextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 3 },
            { name: 'glyphCount', type: 'USHORT', value: coverages.length },
            { name: 'posCount', type: 'USHORT', value: records.length },
            ...coverages.map((coverage, i) => ({ name: 'coverage' + i, type: 'OFFSET16', value: makeCoverageTable(coverage) })),
            ...posLookupRecordFields(records)
        ]);
    }
    check.assert(false, 'GPOS lookup type 7 posFormat must be 1, 2 or 3.');
};

/**
 * @param {{backtrack?: number[], input?: number[], lookahead?: number[], lookupRecords?: GposLookupRecord[], posLookupRecords?: GposLookupRecord[]}} rule
 * @returns {object}
 */
function makeChainPosRule(rule) {
    const backtrack = rule.backtrack || [];
    const input = rule.input || [];
    const lookahead = rule.lookahead || [];
    const records = posLookupRecordsOf(rule);
    return new table.Table('chainPosRule', [
        { name: 'backtrackCount', type: 'USHORT', value: backtrack.length },
        ...ushortFields('backtrack', backtrack),
        { name: 'inputCount', type: 'USHORT', value: input.length + 1 },
        ...ushortFields('input', input),
        { name: 'lookaheadCount', type: 'USHORT', value: lookahead.length },
        ...ushortFields('lookahead', lookahead),
        { name: 'posCount', type: 'USHORT', value: records.length },
        ...posLookupRecordFields(records)
    ]);
}

// Lookup Type 8: Chained Contexts Positioning
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-8-chained-contexts-positioning-subtable
subtableMakers[8] = function makeLookup8(subtable) {
    if (subtable.posFormat === 1) {
        return new table.Table('chainContextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 },
            { name: 'coverage', type: 'OFFSET16', value: makeCoverageTable(subtable.coverage) },
            ...ruleSetListFields('chainPosRuleSet', subtable.chainRuleSets, makeChainPosRule)
        ]);
    } else if (subtable.posFormat === 2) {
        return new table.Table('chainContextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 2 },
            { name: 'coverage', type: 'OFFSET16', value: makeCoverageTable(subtable.coverage) },
            { name: 'backtrackClassDef', type: 'OFFSET16', value: subtable.backtrackClassDef ? new table.ClassDef(subtable.backtrackClassDef) : null },
            { name: 'inputClassDef', type: 'OFFSET16', value: subtable.inputClassDef ? new table.ClassDef(subtable.inputClassDef) : null },
            { name: 'lookaheadClassDef', type: 'OFFSET16', value: subtable.lookaheadClassDef ? new table.ClassDef(subtable.lookaheadClassDef) : null },
            ...ruleSetListFields('chainPosClassSet', subtable.chainClassSet, makeChainPosRule)
        ]);
    } else if (subtable.posFormat === 3) {
        const records = posLookupRecordsOf(subtable);
        return new table.Table('chainContextPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 3 },
            ...coverageListFields('backtrackCoverage', subtable.backtrackCoverage),
            ...coverageListFields('inputCoverage', subtable.inputCoverage),
            ...coverageListFields('lookaheadCoverage', subtable.lookaheadCoverage),
            { name: 'posCount', type: 'USHORT', value: records.length },
            ...posLookupRecordFields(records)
        ]);
    }
    check.assert(false, 'GPOS lookup type 8 posFormat must be 1, 2 or 3.');
};

// Lookup Type 9: Extension Positioning
// https://docs.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-9-extension-positioning-subtable
// The inner subtable is encoded as a first-class 32-bit offset reference from
// the extension header rather than being emitted and patched in a custom pass.
subtableMakers[9] = function makeLookup9(subtable) {
    // Handle error case from parser (unsupported lookup type)
    if (!subtable || subtable.error || subtable.posFormat === undefined) {
        return new table.Table('extensionPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 },
            { name: 'extensionLookupType', type: 'USHORT', value: 0 },
            { name: 'extensionOffset', type: 'ULONG', value: 0 }
        ]);
    }

    check.argument(subtable.posFormat === 1, 'Extension positioning format must be 1');
    const extLookupType = subtable.extensionLookupType;
    check.argument(extLookupType && extLookupType !== 9, 'Extension cannot wrap another extension');

    // Get the maker for the actual lookup type
    const actualMaker = subtableMakers[extLookupType];
    check.assert(actualMaker, 'No maker for extension lookup type ' + extLookupType);

    // Get the actual subtable data
    const extSubtable = subtable.extensionSubtable || subtable.extension;

    if (extSubtable && !extSubtable.error) {
        const actualTable = actualMaker(extSubtable);
        return new table.Table('extensionPosTable', [
            { name: 'posFormat', type: 'USHORT', value: 1 },
            { name: 'extensionLookupType', type: 'USHORT', value: extLookupType },
            { name: 'extensionOffset', type: 'OFFSET32', value: actualTable, targetScope: 'root' }
        ]);
    }

    // No subtable data available
    return new table.Table('extensionPosTable', [
        { name: 'posFormat', type: 'USHORT', value: 1 },
        { name: 'extensionLookupType', type: 'USHORT', value: extLookupType || 0 },
        { name: 'extensionOffset', type: 'ULONG', value: 0 }
    ]);
};

/**
 * @param {GposTable} gpos
 * @returns {object}
 */
function makeGposTable(gpos) {
    const hasFeatureVariations = gpos.variations && gpos.variations.length > 0;
    /** @param {GposLookupTable[]} lookups */
    const build = (lookups) => {
        /** @type {Array<{name: string, type: string, value?: unknown}>} */
        const fields = [
            {name: 'version', type: 'ULONG', value: hasFeatureVariations ? 0x00010001 : 0x10000},
            {name: 'scripts', type: 'TABLE', value: new table.ScriptList(gpos.scripts)},
            {name: 'features', type: 'TABLE', value: new table.FeatureList(gpos.features)},
            {name: 'lookups', type: 'TABLE', value: new table.LookupList(lookups.map(compactSinglePosLookup), subtableMakers)}
        ];
        if (hasFeatureVariations) {
            fields.push({
                name: 'featureVariations',
                type: 'OFFSET32',
                value: featureVariationsTable.make(gpos.variations)
            });
        }
        return new table.Table('GPOS', fields);
    };
    return table.makeLayoutTableWithinReach(build, gpos.lookups, 9);
}

export { packPairPosFormat1Lookup, compactSinglePosLookup };
export default { parse: parseGposTable, make: makeGposTable, packPairPosFormat1Lookup };
