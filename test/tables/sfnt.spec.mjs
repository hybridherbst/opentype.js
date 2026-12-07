import assert from 'assert';
import Font from '../../src/font.mjs';
import sfnt from '../../src/tables/sfnt.mjs';
import name from '../../src/tables/name.mjs';
import { encode } from '../../src/types.mjs';
import { Glyph, Path, parse } from '../../src/opentype.mjs';

function encodeAndParseTable(table, parser) {
    const bytes = encode.TABLE(table);
    const data = new DataView(new ArrayBuffer(bytes.length), 0);
    for (let k = 0; k < bytes.length; k++) {
        data.setUint8(k, bytes[k]);
    }

    return parser(data, 0);
}

describe('tables/sfnt.js', ()=>{
    let font;
    const defaultFont = {
        familyName: 'MyFont',
        styleName: 'Medium',
        unitsPerEm: 1000,
        ascender: 800,
        descender: 0,
    };

    describe('fontToSfntTable', () => {
        beforeEach(function() {
            font = new Font({...defaultFont});
        });

        it('should create an sfnt table object', ()=>{
            const sfnt_table = sfnt.fontToTable(font);
            assert.ok(sfnt_table);
            assert.equal(sfnt_table.tableName, 'sfnt');
        });

        it('should set default values when no name values are set', ()=>{
            const sfnt_table = sfnt.fontToTable(font);
            const name_table = sfnt_table.tables.find((table)=>table.tableName == 'name');

            assert.ok(name_table);
            
            const parsedNameTable = encodeAndParseTable(name_table, name.parse);

            // macintosh entries are skipped by default in modern fonts
            // per fontspector recommendation (no_mac_entries)
            assert.deepEqual(parsedNameTable, {
                windows: {
                    fontFamily: { en: `${defaultFont.familyName} ${defaultFont.styleName}` }, // Legacy non-RIBBI family
                    fontSubfamily: { en: 'Regular' }, // Legacy RIBBI style
                    fullName: { en: `${defaultFont.familyName} ${defaultFont.styleName}` }, // 'MyFont Medium'
                    version: { en: 'Version 0.1' },
                    postScriptName: { en: `${defaultFont.familyName}-${defaultFont.styleName}` },
                    uniqueID: { en: `NONE:${defaultFont.familyName} ${defaultFont.styleName}` },
                    preferredFamily: { en: defaultFont.familyName }, // 'MyFont'
                    preferredSubfamily: { en: defaultFont.styleName }, // 'Medium'
                    description: { en: `${defaultFont.familyName} ${defaultFont.styleName} font` } // Auto-generated description
                }
            });
        });

        it('should set values in the names table with the values of the font object\'s names property', ()=>{
            const fontFamily = 'Original Name';
            const fontSubfamily = 'Bold Italic';
            const fullName = 'Original Name Bold Italic';
            const version = 'Version 24';
            const preferredFamily = 'Custom Name';
            const preferredSubfamily = '700 Italic';

            font.names = {
                macintosh: {
                    fontFamily: { en: fontFamily },
                    fontSubfamily: { en: fontSubfamily},
                    fullName: { en: fullName },
                    version: { en: version },
                    preferredFamily: { en: preferredFamily },
                    preferredSubfamily: { en: preferredSubfamily}
                },
                windows: {
                    fontFamily: { en: fontFamily },
                    fontSubfamily: { en: fontSubfamily},
                    fullName: { en: fullName },
                    version: { en: version },
                    preferredFamily: { en: preferredFamily },
                    preferredSubfamily: { en: preferredSubfamily}
                }
            };

            const sfnt_table = sfnt.fontToTable(font);
            const name_table = sfnt_table.tables.find((table)=>table.tableName == 'name');
            const parsedNameTable = encodeAndParseTable(name_table, name.parse);

            // macintosh entries are skipped by default in modern fonts
            // per fontspector recommendation (no_mac_entries)
            assert.deepEqual(parsedNameTable, {
                windows: {
                    fontFamily: { en: fontFamily },
                    fontSubfamily: { en: fontSubfamily},
                    fullName: { en: fullName },
                    version: { en: version },
                    preferredFamily: { en: preferredFamily },
                    preferredSubfamily: { en: preferredSubfamily},
                    postScriptName: { en: 'OriginalName-BoldItalic' },
                    uniqueID: { en: `NONE:${fullName}` },
                    description: { en: `${fontFamily} font` } // Auto-generated description
                }
            });
        });

        it('preserves authored legacy names without inventing typographic names', ()=>{
            const preferredSubfamily = 'Custom Subfamily';
            font.names = { 
                windows: {
                    fontFamily: {en: defaultFont.familyName },
                    fontSubfamily: { en: preferredSubfamily }
                }
            };

            const sfnt_table = sfnt.fontToTable(font);
            const name_table = sfnt_table.tables.find((table)=>table.tableName == 'name');
            const parsedNameTable = encodeAndParseTable(name_table, name.parse);

            assert.deepEqual(parsedNameTable.windows.fontSubfamily, { en: preferredSubfamily });
            assert.equal(parsedNameTable.windows.preferredSubfamily, undefined);
            assert.equal(parsedNameTable.windows.preferredFamily, undefined);
        });

    describe('BASE, vhea and vmtx', () => {
        function makeFont() {
            const f = new Font({ ...defaultFont });
            const square = new Path();
            square.moveTo(0, 0); square.lineTo(500, 0); square.lineTo(500, 600); square.lineTo(0, 600); square.close();
            f.glyphs.push(0, new Glyph({ name: '.notdef', unicode: 0, advanceWidth: 600, path: new Path() }));
            f.glyphs.push(1, new Glyph({ name: 'A', unicode: 65, advanceWidth: 600, path: square }));
            f.glyphs.push(2, new Glyph({ name: 'B', unicode: 66, advanceWidth: 600, path: square }));
            return f;
        }

        it('writes and re-parses BASE, vhea and vmtx', () => {
            const f = makeFont();
            f.tables.base = { horizAxis: { baseTags: ['ideo', 'romn'], scripts: { latn: { defaultBaseline: 'romn', coords: { ideo: -120, romn: 0 } } } } };
            f.tables.vhea = { ascender: 500, descender: -500, lineGap: 0 };
            f.tables.vmtx = { metrics: [
                { advanceHeight: 1000, topSideBearing: 0 },
                { advanceHeight: 1000, topSideBearing: 200 },
                { advanceHeight: 900, topSideBearing: 250 },
            ] };
            const parsed = parse(f.toArrayBuffer());
            assert.deepEqual(parsed.tables.base, f.tables.base);
            assert.deepEqual(parsed.tables.vmtx.metrics, f.tables.vmtx.metrics);
            const v = parsed.tables.vhea;
            assert.equal(v.version, 0x00011000);
            assert.equal(v.ascender, 500);
            assert.equal(v.descender, -500);
            assert.equal(v.numOfLongVerMetrics, 3);
            assert.equal(v.advanceHeightMax, 1000);
            assert.equal(v.minTopSideBearing, 0);
            // bsb = advance - tsb - height: min(1000-200-600, 900-250-600) = 50
            assert.equal(v.minBottomSideBearing, 50);
            assert.equal(v.yMaxExtent, 850);
        });

        it('pads vmtx to the glyph count with the last metric', () => {
            const f = makeFont();
            f.tables.vhea = {};
            f.tables.vmtx = { metrics: [{ advanceHeight: 1000, topSideBearing: 100 }] };
            const parsed = parse(f.toArrayBuffer());
            assert.equal(parsed.tables.vmtx.metrics.length, 3);
            assert.equal(parsed.tables.vhea.numOfLongVerMetrics, 1);
        });

        it('writes none of them unless set', () => {
            const parsed = parse(makeFont().toArrayBuffer());
            assert.equal(parsed.tables.base, undefined);
            assert.equal(parsed.tables.vhea, undefined);
            assert.equal(parsed.tables.vmtx, undefined);
        });
    });
    });
});

