// Compact encoding of chaining contextual rules (GSUB lookup type 6, GPOS lookup type 8).
// https://learn.microsoft.com/typography/opentype/spec/chapter2#chained-sequence-context-format-1-simple-glyph-contexts

/**
 * @typedef {object} ChainContextLookupRecord
 * @property {number} sequenceIndex
 * @property {number} lookupListIndex
 */

/**
 * A chaining contextual rule: glyph sets per position (backtrack closest glyph first) and
 * the lookups it applies.
 * @typedef {object} ChainContextRule
 * @property {number[][]} backtrack
 * @property {number[][]} input
 * @property {number[][]} lookahead
 * @property {ChainContextLookupRecord[]} lookupRecords
 */

/**
 * @typedef {object} ChainContextEncodeOptions
 * @property {'substFormat'|'posFormat'} [formatKey='substFormat'] - `posFormat` for GPOS
 * @property {number} [numGlyphs] - glyphs in the font: a set holding every glyph no other
 *   class of its class definition holds is written as class 0
 * @property {number} [maxSubtableSize=65000] - bytes a class-based subtable may take (its
 *   offsets are 16-bit)
 */

const DEFAULT_MAX_SUBTABLE_SIZE = 65000;

/**
 * A function of a glyph list computed once per list (rules share the lists of their
 * positions, and a list may hold most of the font).
 * @template T
 * @param {(glyphs: number[]) => T} compute
 * @returns {(glyphs: number[]) => T}
 */
function perGlyphList(compute) {
    /** @type {WeakMap<number[], T>} */
    const known = new WeakMap();
    return (glyphs) => {
        let value = known.get(glyphs);
        if (value === undefined) known.set(glyphs, value = compute(glyphs));
        return value;
    };
}

/** Runs of consecutive glyphs in a sorted, unique list. */
const rangeCount = perGlyphList((glyphs) => {
    let ranges = 0;
    for (let i = 0; i < glyphs.length; i++) if (i === 0 || glyphs[i] !== glyphs[i - 1] + 1) ranges++;
    return ranges;
});

/**
 * The smaller coverage table for sorted glyphs.
 * @param {number[]} glyphs - sorted, unique
 * @returns {{format: 1, glyphs: number[]} | {format: 2, ranges: Array<{start: number, end: number, index: number}>}}
 */
function makeCoverage(glyphs) {
    if (4 + 6 * rangeCount(glyphs) >= 4 + 2 * glyphs.length) return { format: 1, glyphs: glyphs.slice() };
    /** @type {Array<{start: number, end: number, index: number}>} */
    const ranges = [];
    for (let index = 0; index < glyphs.length; index++) {
        const glyph = glyphs[index];
        const last = ranges[ranges.length - 1];
        if (last && last.end + 1 === glyph) last.end = glyph;
        else ranges.push({ start: glyph, end: glyph, index });
    }
    return { format: 2, ranges };
}

/** Bytes of the smaller coverage table for sorted, unique glyphs. */
const coverageSize = perGlyphList((glyphs) => Math.min(4 + 2 * glyphs.length, 4 + 6 * rangeCount(glyphs)));

/**
 * The smaller class definition table for the classes of the glyphs (class 0 left out).
 * @param {Uint16Array} classes - class by glyph index
 * @returns {{table: object, size: number}}
 */
function makeClassDef(classes) {
    /** @type {Array<{start: number, end: number, classId: number}>} */
    const ranges = [];
    for (let glyph = 0; glyph < classes.length; glyph++) {
        const value = classes[glyph];
        if (!value) continue;
        const last = ranges[ranges.length - 1];
        if (last && last.end + 1 === glyph && last.classId === value) last.end = glyph;
        else ranges.push({ start: glyph, end: glyph, classId: value });
    }
    if (ranges.length === 0) return { table: { format: 2, ranges: [] }, size: 4 };
    const first = ranges[0].start;
    const span = ranges[ranges.length - 1].end - first + 1;
    const size1 = 6 + 2 * span;
    const size2 = 4 + 6 * ranges.length;
    if (size1 < size2) {
        return { table: { format: 1, startGlyph: first, classes: Array.from(classes.subarray(first, first + span)) }, size: size1 };
    }
    return { table: { format: 2, ranges }, size: size2 };
}

/**
 * @param {number[]} glyphs
 * @returns {number[]}
 */
function sortedSet(glyphs) {
    return [...new Set(glyphs)].sort((a, b) => a - b);
}

/**
 * One class definition being built: its classes by glyph set and by glyph.
 */
class ClassPartition {
    /** @param {number} glyphLimit - above every glyph index in use */
    constructor(glyphLimit) {
        /** @type {Map<string, number>} */
        this.byKey = new Map();
        /** Class by glyph index, 0 for a glyph in no class. */
        this.byGlyph = new Uint16Array(glyphLimit);
        /** Glyphs in a class. */
        this.glyphCount = 0;
        /** @type {number[][]} */
        this.members = [[]];
        /** @type {number|null} Bytes of the class definition, until the classes change. */
        this.size = null;
    }

    /**
     * Bytes of the class definition table: its ranges are those of its classes (two classes
     * never share one), its span runs from the lowest to the highest glyph.
     */
    classDefSize() {
        if (this.size !== null) return this.size;
        let ranges = 0;
        let first = Infinity;
        let last = -1;
        for (const glyphs of this.members) {
            if (glyphs.length === 0) continue;
            ranges += rangeCount(glyphs);
            first = Math.min(first, glyphs[0]);
            last = Math.max(last, glyphs[glyphs.length - 1]);
        }
        this.size = ranges === 0 ? 4 : Math.min(6 + 2 * (last - first + 1), 4 + 6 * ranges);
        return this.size;
    }

    /**
     * The class of a glyph set, added when it shares no glyph with the classes so far;
     * -1 when it overlaps one without being it.
     * @param {number[]} glyphs - sorted, unique
     * @param {string} key
     */
    classOf(glyphs, key) {
        const known = this.byKey.get(key);
        if (known !== undefined) return known;
        if (glyphs.some((glyph) => this.byGlyph[glyph] !== 0)) return -1;
        const value = this.members.length;
        this.members.push(glyphs);
        this.byKey.set(key, value);
        for (const glyph of glyphs) this.byGlyph[glyph] = value;
        this.glyphCount += glyphs.length;
        this.size = null;
        return value;
    }

    /** Remove the classes added after the first `count`. */
    truncate(count) {
        if (this.members.length <= count) return;
        this.size = null;
        while (this.members.length > count) {
            const glyphs = /** @type {number[]} */ (this.members.pop());
            for (const glyph of glyphs) this.byGlyph[glyph] = 0;
            this.glyphCount -= glyphs.length;
        }
        for (const [key, value] of this.byKey) if (value >= count) this.byKey.delete(key);
    }
}

/**
 * Bytes of a rule's sequence lists and lookup records (in a format 1 or 2 rule table).
 * @param {{backtrack: unknown[], input: unknown[], lookahead: unknown[], lookupRecords: unknown[]}} rule
 */
function ruleTableSize(rule) {
    return 8 + 2 * (rule.backtrack.length + rule.input.length - 1 + rule.lookahead.length) + 4 * rule.lookupRecords.length;
}

/**
 * Format 3 subtable of one rule.
 * @param {{backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: ChainContextLookupRecord[]}} rule
 * @param {string} formatKey
 */
function format3(rule, formatKey) {
    return {
        [formatKey]: 3,
        backtrackCoverage: rule.backtrack.map(makeCoverage),
        inputCoverage: rule.input.map(makeCoverage),
        lookaheadCoverage: rule.lookahead.map(makeCoverage),
        lookupRecords: rule.lookupRecords
    };
}

/**
 * @param {{backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: unknown[]}} rule
 */
function format3Size(rule) {
    const positions = [...rule.backtrack, ...rule.input, ...rule.lookahead];
    return 10 + 2 * positions.length + 4 * rule.lookupRecords.length + positions.reduce((sum, glyphs) => sum + coverageSize(glyphs), 0);
}

/**
 * Format 1 subtable (every position one glyph), rules keyed by their first glyph in order.
 * @param {Array<{backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: ChainContextLookupRecord[]}>} rules
 * @param {string} formatKey
 */
function format1(rules, formatKey) {
    /** @type {Map<number, Array<object>>} */
    const sets = new Map();
    for (const rule of rules) {
        const first = rule.input[0][0];
        if (!sets.has(first)) sets.set(first, []);
        /** @type {Array<object>} */ (sets.get(first)).push({
            backtrack: rule.backtrack.map((glyphs) => glyphs[0]),
            input: rule.input.slice(1).map((glyphs) => glyphs[0]),
            lookahead: rule.lookahead.map((glyphs) => glyphs[0]),
            lookupRecords: rule.lookupRecords
        });
    }
    const firsts = [...sets.keys()].sort((a, b) => a - b);
    return { [formatKey]: 1, coverage: makeCoverage(firsts), chainRuleSets: firsts.map((glyph) => sets.get(glyph)) };
}

/**
 * @param {Array<{backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: unknown[]}>} rules
 */
function format1Size(rules) {
    const firsts = sortedSet(rules.map((rule) => rule.input[0][0]));
    return 6 + 2 * firsts.length + coverageSize(firsts) + 4 * firsts.length + rules.reduce((sum, rule) => sum + 2 + ruleTableSize(rule), 0);
}

/**
 * A run of rules whose positions are classes of three class definitions (backtrack,
 * input, lookahead): written as one format 2 subtable, rules keyed by the class of their
 * first glyph in order.
 */
class ClassGroup {
    /** @param {number} glyphLimit - above every glyph index in use */
    constructor(glyphLimit) {
        this.partitions = { backtrack: new ClassPartition(glyphLimit), input: new ClassPartition(glyphLimit), lookahead: new ClassPartition(glyphLimit) };
        /** @type {Array<{rule: {backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: ChainContextLookupRecord[]}, classes: {backtrack: number[], input: number[], lookahead: number[]}}>} */
        this.rules = [];
        this.firsts = new Set();
        /** Keys of the first-position sets `firsts` holds. */
        this.firstKeys = new Set();
        /** @type {number|null} Bytes of the coverage of `firsts`, until it changes. */
        this.firstsSize = null;
        this.ruleBytes = 0;
    }

    /**
     * Add a rule when its positions fit the class definitions; false otherwise (nothing
     * changes).
     * @param {{backtrack: number[][], input: number[][], lookahead: number[][], lookupRecords: ChainContextLookupRecord[], keys: {backtrack: string[], input: string[], lookahead: string[]}}} rule
     * @param {number} maxSize
     */
    add(rule, maxSize) {
        const contexts = /** @type {const} */ (['backtrack', 'input', 'lookahead']);
        const counts = contexts.map((context) => this.partitions[context].members.length);
        const rollback = () => {
            for (let i = 0; i < contexts.length; i++) this.partitions[contexts[i]].truncate(counts[i]);
        };
        /** @type {{backtrack: number[], input: number[], lookahead: number[]}} */
        const classes = { backtrack: [], input: [], lookahead: [] };
        for (const context of contexts) {
            for (let i = 0; i < rule[context].length; i++) {
                const value = this.partitions[context].classOf(rule[context][i], rule.keys[context][i]);
                if (value < 0) { rollback(); return false; }
                classes[context].push(value);
            }
        }
        const ruleBytes = this.ruleBytes + 2 + ruleTableSize(rule);
        if (this.rules.length > 0) {
            // A bound first (a class definition range per glyph), the exact size near the limit.
            const glyphs = contexts.reduce((sum, context) => sum + this.partitions[context].glyphCount, 0);
            const bound = 12 + 6 * glyphs + 4 + 2 * (this.firsts.size + rule.input[0].length) + 6 * this.partitions.input.members.length + ruleBytes;
            if (bound > maxSize && this.estimate(ruleBytes, this.firstKeys.has(rule.keys.input[0]) ? [] : rule.input[0]) > maxSize) { rollback(); return false; }
        }
        this.rules.push({ rule, classes });
        if (!this.firstKeys.has(rule.keys.input[0])) {
            this.firstKeys.add(rule.keys.input[0]);
            for (const glyph of rule.input[0]) this.firsts.add(glyph);
            this.firstsSize = null;
        }
        this.ruleBytes = ruleBytes;
        return true;
    }

    /**
     * @param {number} ruleBytes
     * @param {number[]} [extraFirsts]
     */
    estimate(ruleBytes, extraFirsts = []) {
        let firstsSize = this.firstsSize;
        if (extraFirsts.length > 0) firstsSize = coverageSize(sortedSet([...this.firsts, ...extraFirsts]));
        else if (firstsSize === null) firstsSize = this.firstsSize = coverageSize(sortedSet([...this.firsts]));
        const { backtrack, input, lookahead } = this.partitions;
        const classDefs = backtrack.classDefSize() + input.classDefSize() + lookahead.classDefSize();
        return 12 + 2 * input.members.length + firstsSize + classDefs + 4 * input.members.length + ruleBytes;
    }

    size() {
        return this.estimate(this.ruleBytes);
    }

    /**
     * Class 0 for the set holding every glyph the other classes do not (with `numGlyphs`).
     * @param {number|undefined} numGlyphs
     * @returns {{backtrack: (value: number) => number, input: (value: number) => number, lookahead: (value: number) => number}}
     */
    renumber(numGlyphs) {
        /** @type {Record<string, (value: number) => number>} */
        const maps = {};
        for (const context of /** @type {const} */ (['backtrack', 'input', 'lookahead'])) {
            const partition = this.partitions[context];
            let zero = -1;
            if (numGlyphs && partition.glyphCount === numGlyphs) {
                // The largest class takes class 0 (it must hold every glyph the others do not).
                let largest = 0;
                for (let value = 1; value < partition.members.length; value++) if (partition.members[value].length > largest) { largest = partition.members[value].length; zero = value; }
            }
            maps[context] = zero < 0 ? (value) => value : (value) => value === zero ? 0 : value < zero ? value : value - 1;
            if (zero >= 0) {
                const map = maps[context];
                partition.byGlyph = partition.byGlyph.map((value) => value ? map(value) : 0);
                partition.members = partition.members.filter((_, value) => value !== zero);
            }
        }
        return /** @type {{backtrack: (value: number) => number, input: (value: number) => number, lookahead: (value: number) => number}} */ (maps);
    }

    /**
     * @param {string} formatKey
     * @param {number|undefined} numGlyphs
     */
    encode(formatKey, numGlyphs) {
        const maps = this.renumber(numGlyphs);
        /** @type {Array<Array<object>|null>} */
        const sets = new Array(this.partitions.input.members.length).fill(null);
        for (const { rule, classes } of this.rules) {
            const first = maps.input(classes.input[0]);
            if (!sets[first]) sets[first] = [];
            /** @type {Array<object>} */ (sets[first]).push({
                backtrack: classes.backtrack.map(maps.backtrack),
                input: classes.input.slice(1).map(maps.input),
                lookahead: classes.lookahead.map(maps.lookahead),
                lookupRecords: rule.lookupRecords
            });
        }
        while (sets.length > 1 && sets[sets.length - 1] === null) sets.pop();
        return {
            [formatKey]: 2,
            coverage: makeCoverage(sortedSet([...this.firsts])),
            backtrackClassDef: makeClassDef(this.partitions.backtrack.byGlyph).table,
            inputClassDef: makeClassDef(this.partitions.input.byGlyph).table,
            lookaheadClassDef: makeClassDef(this.partitions.lookahead.byGlyph).table,
            chainClassSet: sets
        };
    }
}

// HarfBuzz from 12.3.1 until 15.0 takes an empty entry of its coverage cache for these glyphs
// as "not covered" and passes over a class-based subtable they start (formats 1 and 3 are
// unaffected): https://github.com/harfbuzz/harfbuzz/issues/6418
const FIRST_UNCACHEABLE_GLYPH = 0x7F00;
const LAST_UNCACHEABLE_GLYPH = 0x7FFF;

/** @param {Set<number>} firsts */
function classesReadEverywhere(firsts) {
    for (const glyph of firsts) if (glyph >= FIRST_UNCACHEABLE_GLYPH && glyph <= LAST_UNCACHEABLE_GLYPH) return false;
    return true;
}

/**
 * Encode chaining contextual rules into the smallest valid subtables that apply them in
 * the same order (the first rule matching at a position applies). Consecutive rules whose
 * positions are classes of shared class definitions (each position set equal to or
 * disjoint from the sets the same context already uses) share a class-based subtable
 * (format 2); such a run becomes a glyph-based subtable (format 1) when every position is
 * one glyph and that is smaller, or one coverage-based subtable per rule (format 3) when
 * that is smaller. A subtable at a position that matches no rule passes to the next one,
 * so splitting the rules into runs keeps their order.
 *
 * The subtables are in the form the GSUB lookup type 6 and GPOS lookup type 8 writers
 * take. Each rule's `lookupRecords` array is referenced, not copied, by the subtable (or
 * rule) it becomes, so records filled in later (lookup indexes known only once every
 * lookup is placed) reach the encoded subtables.
 * @param {ChainContextRule[]} rules
 * @param {ChainContextEncodeOptions} [options]
 * @returns {Array<object>}
 */
export function encodeChainContextRules(rules, options = {}) {
    const formatKey = options.formatKey || 'substFormat';
    const maxSize = options.maxSubtableSize || DEFAULT_MAX_SUBTABLE_SIZE;
    const numGlyphs = options.numGlyphs;
    // Equal sets share one sorted list and key, so work per set is done once.
    /** @type {Map<string, {glyphs: number[], key: string}>} */
    const sets = new Map();
    const setOf = perGlyphList((glyphs) => {
        const sorted = sortedSet(glyphs);
        const key = sorted.join(',');
        let set = sets.get(key);
        if (!set) sets.set(key, set = { glyphs: sorted, key });
        return set;
    });
    const normalized = rules
        .filter((rule) => rule && Array.isArray(rule.input) && rule.input.length > 0)
        .map((rule) => {
            const backtrack = (rule.backtrack || []).map(setOf);
            const input = rule.input.map(setOf);
            const lookahead = (rule.lookahead || []).map(setOf);
            const glyphs = (/** @type {{glyphs: number[]}} */ set) => set.glyphs;
            const key = (/** @type {{key: string}} */ set) => set.key;
            return {
                backtrack: backtrack.map(glyphs), input: input.map(glyphs), lookahead: lookahead.map(glyphs),
                lookupRecords: rule.lookupRecords || [],
                keys: { backtrack: backtrack.map(key), input: input.map(key), lookahead: lookahead.map(key) }
            };
        });

    /** @type {Array<ClassGroup | {lone: typeof normalized[number]}>} */
    const groups = [];
    let glyphLimit = numGlyphs || 0;
    for (const { glyphs } of sets.values()) if (glyphs.length > 0) glyphLimit = Math.max(glyphLimit, glyphs[glyphs.length - 1] + 1);
    let group = new ClassGroup(glyphLimit);
    for (const rule of normalized) {
        // A position no glyph fills never matches: the rule is written as it is, alone.
        if ([...rule.backtrack, ...rule.input, ...rule.lookahead].some((glyphs) => glyphs.length === 0)) {
            if (group.rules.length > 0) groups.push(group);
            group = new ClassGroup(glyphLimit);
            groups.push({ lone: rule });
            continue;
        }
        if (group.add(rule, maxSize)) continue;
        if (group.rules.length > 0) groups.push(group);
        group = new ClassGroup(glyphLimit);
        // A rule whose own sets overlap within a context has coverages of its own.
        if (!group.add(rule, Infinity)) groups.push({ lone: rule });
    }
    if (group.rules.length > 0) groups.push(group);

    /** @type {Array<object>} */
    const subtables = [];
    for (const run of groups) {
        if (!(run instanceof ClassGroup)) {
            subtables.push(format3(run.lone, formatKey));
            continue;
        }
        const runRules = run.rules.map((entry) => entry.rule);
        const single = runRules.every((rule) => [...rule.backtrack, ...rule.input, ...rule.lookahead].every((glyphs) => glyphs.length === 1));
        /** @type {Array<{size: number, make: () => Array<object>}>} */
        const candidates = [
            { size: runRules.reduce((sum, rule) => sum + format3Size(rule), 0), make: () => runRules.map((rule) => format3(rule, formatKey)) }
        ];
        if (classesReadEverywhere(run.firsts)) candidates.unshift({ size: run.size(), make: () => [run.encode(formatKey, numGlyphs)] });
        if (single) candidates.push({ size: format1Size(runRules), make: () => [format1(runRules, formatKey)] });
        candidates.sort((a, b) => a.size - b.size);
        subtables.push(...candidates[0].make());
    }
    return subtables;
}
