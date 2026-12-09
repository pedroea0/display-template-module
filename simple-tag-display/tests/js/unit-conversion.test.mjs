// =============================================================================
// unit-conversion.test.mjs — unitConversions on both components
// =============================================================================
// NS.units (ctg-common): entry normalization (an entry it cannot trust is
//   dropped whole), unit matching with the degree spellings, the number pattern.
// Display Template: value, units label, bounds and thresholds converted and
//   compared in one unit; typed numeric setpoints refused (UNIT_CONVERTED);
//   Boolean / option / String values untouched; Tag Configuration notes that it
//   edits the tag's own units.
// Click To Graph Chart: conversion at ingest (history, anchors, live values,
//   raw fetches) by the data's domain (value / delta / square / none), a
//   unitConversions change re-maps stored values without a new history request,
//   the model and PenVMs carry the converted units / range, and automatic axes
//   group by the converted label.
// =============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, FILES } from './_stubs.mjs';

const S = 1000, M = 60 * S;
const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);
const GOOD = { code: 192, name: 'Good', level: 'good' };
const C2F = { from: '°C', to: '°F', scale: 1.8, offset: 32 };
const C2K = { from: 'degC', to: 'K', scale: 1, offset: 273.15 };

function load() {
  const env = createEnv();
  for (const f of FILES) env.load(f, '2.2.0-feedc0de');
  return { env, NS: env.window.__CTG, C: env.window.__CTG.chart };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} != ${b}`);
const nearAll = (arr, exp, msg) => { assert.equal(arr.length, exp.length, msg); arr.forEach((x, i) => near(x, exp[i], msg)); };

// ---- NS.units ---------------------------------------------------------------------------------------------------
test('NS.units.normalize: trusted entries only, defaults, numeric strings, decimals, at most 32', () => {
  const { NS } = load();
  const n = (x) => plain(NS.units.normalize(x));
  assert.deepEqual(n(undefined), []);
  assert.deepEqual(n({ from: 'x' }), [], 'not an array');
  assert.deepEqual(n([C2F]), [{ from: '°C', to: '°F', scale: 1.8, offset: 32, format: '', decimals: null }]);
  assert.deepEqual(n([{ from: '  psi ', to: ' kPa ', scale: '6.894757', offset: '' }]),
    [{ from: 'psi', to: 'kPa', scale: 6.894757, offset: 0, format: '', decimals: null }], 'trimmed; numeric strings; empty = default');
  assert.deepEqual(n([{ from: 'bar' }]), [{ from: 'bar', to: '', scale: 1, offset: 0, format: '', decimals: null }], 'a pure relabel');
  // dropped whole: no from, scale <= 0 / not a number, offset not finite, not an object
  for (const bad of [{ to: 'x' }, { from: '   ' }, { from: 'a', scale: 0 }, { from: 'a', scale: -1.8 }, { from: 'a', scale: 'x' },
    { from: 'a', scale: Infinity }, { from: 'a', offset: NaN }, { from: 'a', offset: '1e999' }, { from: 'a', offset: {} }, null, 'x', 5,
    { from: 'x'.repeat(65) }]) {
    assert.deepEqual(n([bad]), [], JSON.stringify(bad));
  }
  assert.deepEqual(n([{ from: 'a', decimals: 2 }, { from: 'b', decimals: 2.5 }, { from: 'c', decimals: 16 }, { from: 'd', decimals: -1 }])
    .map((e) => e.decimals), [2, null, null, null]);
  assert.equal(n(Array.from({ length: 40 }, (_, i) => ({ from: 'u' + i }))).length, 32);
});

test('NS.units.find: first match, degree spellings are one unit, other units exact', () => {
  const { NS } = load();
  const list = NS.units.normalize([C2F, { from: '°C', to: 'second' }, { from: 'kPa', to: 'psi', scale: 0.145038 }]);
  for (const u of ['°C', ' °C ', '℃', 'ºC', 'degC', 'deg C', 'DEGC', '°c']) {
    assert.equal(NS.units.find(list, u) && NS.units.find(list, u).to, '°F', u);
  }
  assert.equal(NS.units.find(list, '°F'), null);
  assert.equal(NS.units.find(list, 'C'), null, 'a bare C is not degrees');
  assert.equal(NS.units.find(list, 'kpa'), null, 'other units match exactly');
  assert.equal(NS.units.find(list, 'kPa').to, 'psi');
  assert.equal(NS.units.find(list, ''), null);
  assert.equal(NS.units.find(list, null), null);
  assert.equal(NS.units.find(NS.units.normalize([C2K]), '℃').to, 'K', 'degC entry matches a ℃ tag');
  assert.equal(NS.units.key('℉'), '°F');
});

test('NS.units.apply / invert / pattern', () => {
  const { NS } = load();
  const [e] = NS.units.normalize([C2F]);
  near(NS.units.apply(e, 100), 212);
  near(NS.units.invert(e, 212), 100);
  assert.equal(NS.units.apply(e, null), null);
  assert.equal(NS.units.apply(null, 5), 5);
  assert.equal(NS.units.pattern(e, '#,##0.0'), '', 'no preference: the usual pattern');
  assert.equal(NS.units.pattern(NS.units.normalize([{ from: 'a', decimals: 2 }])[0], '#,##0.0'), '#,##0.00');
  assert.equal(NS.units.pattern(NS.units.normalize([{ from: 'a', decimals: 0 }])[0], '0.00'), '0');
  assert.equal(NS.units.pattern(NS.units.normalize([{ from: 'a', format: '0.000' }])[0], '#,##0.0'), '0.000');
});

// ---- Display Template -----------------------------------------------------------------------------------------
function tree(obj) {
  return { read(p) { let v = obj; for (const k of String(p).split('.')) { if (v == null || typeof v !== 'object') return undefined; v = v[k]; } return v; } };
}
const cap = (allowed, reason = null) => ({ allowed, reason });
/** [default]CTG/Temp in degC (Float8, 0..100). */
function snapC(over = {}) {
  return Object.assign({
    status: 'ok', tagPath: '[default]CTG/Temp', tagName: 'Temp',
    value: { v: 20, t: 1, type: 'Float8', q: GOOD },
    meta: { engUnit: '°C', engLow: 0, engHigh: 100, formatString: '#,##0.0', dataType: 'Float8', canWrite: true, readOnly: false, tagType: 'AtomicTag' },
    history: { available: true, enabled: true, provider: 'Core Historian', reason: 'ok' },
    alarms: { live: false, hasActive: false, hasUnacked: false, highestActivePriority: null, highestUnackedPriority: null, limits: { low: null, high: null } },
    capabilities: { write: Object.assign(cap(true), { audit: 'profile' }), configEdit: cap(true), trend: cap(true), changeHistory: cap(true) },
    trend: { group: 'default', trending: false, count: 0, max: 32 },
    writeLimits: { low: 0, high: 100, inclusive: true, source: 'eng' },
  }, over);
}
const cfgOf = (NS, props) => NS.dt.makeReducer()(tree(Object.assign({ tagPath: '[default]CTG/Temp' }, props)));
const D = (snap) => ({ snap, stale: false, staleReason: null, phase: 'ready' });
const ENV = { locale: 'en-US', timeZone: 'UTC', canInteract: true, designMode: false, designer: false, frameBlocked: false };

test('DT reducer: unitConversions normalized like NS.units, default []', () => {
  const { NS } = load();
  assert.deepEqual(plain(cfgOf(NS, {}).unitConversions), []);
  const cfg = cfgOf(NS, { unitConversions: [C2F, { from: 'x', scale: 0 }, 'junk'] });
  assert.deepEqual(plain(cfg.unitConversions), [{ from: '°C', to: '°F', scale: 1.8, offset: 32, format: '', decimals: null }]);
  assert.deepEqual(plain(cfgOf(NS, { unitConversions: 'oops' }).unitConversions), []);
  // the reducer is memoized: a new tree with another list gives another result
  const reduce = NS.dt.makeReducer();
  const a = reduce(tree({ tagPath: 'x', unitConversions: [C2F] }));
  const b = reduce(tree({ tagPath: 'x', unitConversions: [C2K] }));
  assert.equal(b.unitConversions[0].to, 'K');
  assert.equal(a.unitConversions[0].to, '°F');
});

test('DT resolve: value, units label, pattern and class follow the matching entry only', () => {
  const { NS } = load();
  const r = (props, snap = snapC()) => NS.dt.resolve(cfgOf(NS, props), D(snap), ENV);
  const off = r({});
  assert.equal(off.valueText, '20.0');
  assert.equal(off.unitsText, '°C');
  assert.equal(off.conversion, null);
  assert.ok(!off.rootClasses.includes('dt--converted'));
  const on = r({ unitConversions: [C2F] });
  assert.equal(on.valueText, '68.0', 'tag pattern kept');
  near(on.numeric, 68);
  assert.equal(on.unitsText, '°F');
  assert.deepEqual(plain(on.conversion), { from: '°C', to: '°F' });
  assert.ok(on.rootClasses.includes('dt--converted'));
  assert.equal(r({ unitConversions: [C2F], units: { text: 'deg C' } }).unitsText, '°F', 'to wins over units.text');
  assert.equal(r({ unitConversions: [C2F], units: { visible: false } }).unitsText, '');
  assert.equal(r({ unitConversions: [C2F], units: { placement: 'label' } }).labelDisplay, 'Temp (°F)');
  assert.equal(r({ unitConversions: [Object.assign({ decimals: 2 }, C2F)] }).valueText, '68.00');
  assert.equal(r({ unitConversions: [Object.assign({ format: '0' }, C2F)] }).valueText, '68');
  assert.equal(r({ unitConversions: [C2K] }).valueText, '293.2', 'degC entry, °C tag');
  // another unit, a Boolean, option states and a String: untouched
  assert.equal(r({ unitConversions: [C2F] }, snapC({ meta: Object.assign({}, snapC().meta, { engUnit: 'kPa' }) })).valueText, '20.0');
  const bool = r({ unitConversions: [C2F], states: { boolean: { trueText: 'On', falseText: 'Off' } } },
    snapC({ value: { v: true, t: 1, type: 'Boolean', q: GOOD }, meta: Object.assign({}, snapC().meta, { dataType: 'Boolean' }) }));
  assert.equal(bool.valueText, 'On');
  assert.equal(bool.conversion, null);
  const opt = r({ unitConversions: [C2F], states: { options: [{ value: 20, label: 'Normal' }] } });
  assert.equal(opt.valueText, 'Normal');
  assert.equal(opt.conversion, null);
  const str = r({ unitConversions: [C2F] }, snapC({ value: { v: 'abc', t: 1, type: 'String', q: GOOD }, meta: Object.assign({}, snapC().meta, { dataType: 'String' }) }));
  assert.equal(str.valueText, 'abc');
  assert.equal(str.conversion, null);
});

test('DT bounds and thresholds: limits from the tag are converted, compared in display units', () => {
  const { NS } = load();
  const r = (props, v) => NS.dt.resolve(cfgOf(NS, Object.assign({ unitConversions: [C2F] }, props)), D(snapC({ value: { v, t: 1, type: 'Float8', q: GOOD } })), ENV);
  // engineering limits 0..100 degC -> 32..212 degF
  const eng = r({ bounds: { enabled: true } }, 20);
  near(eng.bounds.low, 32); near(eng.bounds.high, 212);
  assert.equal(eng.bounds.state, null);
  assert.equal(r({ bounds: { enabled: true } }, 101).bounds.state, 'high');
  assert.equal(r({ bounds: { enabled: true } }, -1).bounds.state, 'low');
  // bounds.high is read in the tag's units (like the alarm / engineering limits it usually comes from)
  const ov = r({ bounds: { enabled: true, high: 25 } }, 26);
  near(ov.bounds.high, 77);
  assert.equal(ov.bounds.state, 'high');
  assert.ok(ov.rootClasses.includes('dt--high'));
  // alarm limits from the tag
  const al = NS.dt.resolve(cfgOf(NS, { unitConversions: [C2F], bounds: { enabled: true, useEngLimits: false, lowAlarmName: 'Lo' } }),
    D(snapC({ alarms: Object.assign({}, snapC().alarms, { limits: { low: { name: 'Lo', value: 10 }, high: null } }) })), ENV);
  near(al.bounds.low, 50);
  // compareDisplayed: 24.99 degC = 76.982 degF, shown as 77.0 at the high limit 77 (exclusive)
  const exact = r({ bounds: { enabled: true, high: 25, inclusive: false } }, 24.99);
  assert.equal(exact.bounds.state, null);
  const shown = r({ bounds: { enabled: true, high: 25, inclusive: false, compareDisplayed: true } }, 24.99);
  assert.equal(shown.valueText, '77.0');
  assert.equal(shown.bounds.state, 'high');
  // thresholds (tag units) against the converted value
  const th = { alarms: { colorMode: 'thresholds', thresholds: [{ priority: 'High', above: 30 }, { priority: 'Low', below: 5 }] } };
  assert.equal(r(th, 29).alarm, null);
  assert.equal(r(th, 31).alarm.name, 'High');
  assert.equal(r(th, 4).alarm.name, 'Low');
  // the pure helpers take the entry
  const [e] = NS.units.normalize([C2F]);
  const cfg = cfgOf(NS, { bounds: { enabled: true, high: 25 } });
  assert.equal(NS.dt.evalBounds(cfg, snapC(), { kind: 'number', numeric: 78 }, '', e).state, 'high');
  assert.equal(NS.dt.evalBounds(cfg, snapC(), { kind: 'number', numeric: 78 }, '', null).state, 'high', 'raw 78 > 25 too');
  assert.equal(NS.dt.evalBounds(cfg, snapC(), { kind: 'number', numeric: 76 }, '', e).state, null);
});

test('DT setpoint: typed numeric entry is refused while converted; options, Boolean and String are not', () => {
  const { NS } = load();
  const sp = { setpoint: { enabled: true } };
  const g = (props, snap = snapC()) => NS.dt.writeGuard(cfgOf(NS, props), D(snap), ENV);
  assert.equal(g(sp).allowed, true);
  const conv = g(Object.assign({ unitConversions: [C2F] }, sp));
  assert.equal(conv.allowed, false);
  assert.equal(conv.code, 'UNIT_CONVERTED');
  assert.equal(conv.show, true, 'still shown (greyed) with the reason');
  assert.match(conv.text, /converted to °F/);
  assert.match(conv.text, /\(°C\)/);
  const noLabel = g(Object.assign({ unitConversions: [{ from: '°C', scale: 1.8, offset: 32 }] }, sp));
  assert.equal(noLabel.code, 'UNIT_CONVERTED');
  assert.doesNotMatch(noLabel.text, /converted to/);
  // integers too; not another unit
  assert.equal(g(Object.assign({ unitConversions: [C2F] }, sp), snapC({ value: { v: 20, t: 1, type: 'Int4', q: GOOD }, meta: Object.assign({}, snapC().meta, { dataType: 'Int4' }) })).code, 'UNIT_CONVERTED');
  assert.equal(g(Object.assign({ unitConversions: [{ from: 'kPa', to: 'psi', scale: 0.145 }] }, sp)).allowed, true);
  // option lists, Booleans and strings carry no unit
  assert.equal(g({ unitConversions: [C2F], setpoint: { enabled: true, options: [{ value: 20 }, { value: 25 }] } }).allowed, true);
  assert.equal(g(Object.assign({ unitConversions: [C2F] }, sp), snapC({ value: { v: true, t: 1, type: 'Boolean', q: GOOD }, meta: Object.assign({}, snapC().meta, { dataType: 'Boolean' }) })).allowed, true);
  assert.equal(g(Object.assign({ unitConversions: [C2F] }, sp), snapC({ value: { v: 'a', t: 1, type: 'String', q: GOOD }, meta: Object.assign({}, snapC().meta, { dataType: 'String' }), writeLimits: null })).allowed, true);
  // the menu's Set Value item is disabled with the same reason
  const cfg = cfgOf(NS, Object.assign({ unitConversions: [C2F] }, sp));
  const guard = NS.dt.writeGuard(cfg, D(snapC()), ENV);
  const items = NS.dt.menuModel(cfg, snapC(), { guard }).items;
  const set = items.find((i) => i.kind === 'setValue');
  assert.equal(set.disabled, true);
  assert.equal(set.hint, guard.text);
  // resolve exposes the guard to the renderer
  assert.equal(NS.dt.resolve(cfg, D(snapC()), ENV).guard.code, 'UNIT_CONVERTED');
});

test('DT Tag Configuration edits the tag’s own units and says so while converted', () => {
  const { NS } = load();
  const find = (node, pred) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const n of node) { const f = find(n, pred); if (f) return f; } return null; }
    if (pred(node)) return node;
    return find(node.children, pred);
  };
  const dlg = (props) => {
    const cfg = cfgOf(NS, Object.assign({ menu: { configEdit: { enabled: true } } }, props));
    const c = new NS.dt.ConfigDialog({ cfg, d: D(snapC()), env: ENV, target: { tagPath: '[default]CTG/Temp' }, vm: { labelText: 'Temp', tagName: 'Temp' },
      submit: () => Promise.resolve({ ok: true }), onClose() {} });
    return c;
  };
  const plainDlg = dlg({});
  assert.equal(find(plainDlg.render(), (n) => n.props && n.props['data-dt-converted']), null);
  const conv = dlg({ unitConversions: [C2F] });
  assert.equal(conv.initial.unit, '°C', 'the field holds the tag’s EngUnit');
  assert.equal(conv.initial.high, '100');
  const note = find(conv.render(), (n) => n.props && n.props['data-dt-converted']);
  assert.ok(note, 'note shown');
  assert.match(String(note.children[0]), /tag’s own \(°C\)/);
});

// ---- Click To Graph Chart: pure parts ---------------------------------------------------------------------------
test('chart reduceProps: unitConversions normalized; a change is structural, never a data reload', () => {
  const { C } = load();
  const p0 = C.reduceProps({});
  assert.deepEqual(plain(p0.unitConversions), []);
  const p1 = C.reduceProps({ unitConversions: [C2F, { from: '' }, { from: 'Y', scale: '2', offset: '1' }, 'junk', { from: 'Z', scale: -1 }] });
  assert.deepEqual(plain(p1.unitConversions), [
    { from: '°C', to: '°F', scale: 1.8, offset: 32, format: '', decimals: null },
    { from: 'Y', to: '', scale: 2, offset: 1, format: '', decimals: null },
  ]);
  assert.equal(p1.dataHash, p0.dataHash);
  assert.notEqual(p1.structuralHash, p0.structuralHash);
});

test('chart convKind / convMap: value, delta, square, none', () => {
  const { C, NS } = load();
  const [e] = NS.units.normalize([C2F]);
  const cases = [
    ['raw', 'StdDev', 'value'], ['aggregated', 'MinMax', 'value'], ['aggregated', 'Average', 'value'], ['aggregated', 'LastValue', 'value'],
    ['aggregated', 'SimpleAverage', 'value'], ['aggregated', 'Minimum', 'value'], ['aggregated', 'Maximum', 'value'], [null, 'default', 'value'],
    ['aggregated', 'Range', 'delta'], ['aggregated', 'StdDev', 'delta'], ['aggregated', 'Variance', 'square'],
    ['aggregated', 'Count', 'none'], ['aggregated', 'Sum', 'none'], ['aggregated', 'DurationOn', 'none'], ['aggregated', 'DurationOff', 'none'],
    ['aggregated', 'CountOn', 'none'], ['aggregated', 'CountOff', 'none'], ['aggregated', 'PctGood', 'none'], ['aggregated', 'PctBad', 'none'],
  ];
  for (const [mode, agg, kind] of cases) assert.equal(C.convKind(mode, agg), kind, `${mode} ${agg}`);
  assert.deepEqual(plain(C.convMap(e, 'value')), { s: 1.8, o: 32 });
  assert.deepEqual(plain(C.convMap(e, 'delta')), { s: 1.8, o: 0 });
  near(C.convMap(e, 'square').s, 3.24);
  assert.equal(C.convMap(e, 'square').o, 0);
  assert.deepEqual(plain(C.convMap(e, 'none')), { s: 1, o: 0 });
  assert.deepEqual(plain(C.convMap(null, 'value')), { s: 1, o: 0 });
});

test('SeriesStore: history, anchor and live values converted at ingest; setUnit re-maps in place', () => {
  const { C, NS } = load();
  const [f] = NS.units.normalize([C2F]);
  const [k] = NS.units.normalize([C2K]);
  const st = new C.SeriesStore();
  const dk = C.dataKeyOf('[default]T', 'default');
  st.ensure(dk, '[default]T', 'default');
  assert.equal(st.setUnit(dk, f), false, 'nothing stored yet');
  const pd = st.applyFull(dk, { status: 'ok', t: [1000, 2000, 3000], v: [0, null, 100], anchor: { t: 500, v: -40 } },
    { start: 0, end: 4000, mode: 'raw', aggregation: 'MinMax', bucketMs: null });
  assert.deepEqual(plain(pd.v), [32, null, 212], 'bad quality stays null');
  near(pd.anchor.v, -40);
  st.addLive(dk, { v: 37, q: GOOD, t: 5000 });
  near(pd.live.v[0], 98.6);
  near(pd.liveLatest.v, 98.6);
  assert.equal(pd.liveLatest.rawV, 37);
  st.addLive(dk, { v: 1, q: { level: 'bad', name: 'Bad' }, t: 6000 });
  assert.equal(pd.live.v[1], null);
  const rev = pd.baseRev;
  assert.equal(st.setUnit(dk, k), true);
  assert.ok(pd.baseRev > rev, 'a structural revision: the plots rebuild');
  nearAll(pd.v.filter((x) => x != null), [273.15, 373.15]);
  near(pd.anchor.v, 233.15);
  near(pd.live.v[0], 310.15);
  assert.equal(pd.live.v[1], null);
  assert.equal(st.setUnit(dk, k), false, 'same entry: no change');
  assert.equal(st.setUnit(dk, null), true);
  nearAll(pd.v.filter((x) => x != null), [0, 100]);
  near(pd.live.v[0], 37);
  // an incremental tick after the change is converted with the current entry
  st.setUnit(dk, f);
  st.applyIncremental(dk, { status: 'ok', t: [7000], v: [50] }, { start: 0, end: 8000, mode: 'raw', aggregation: 'MinMax', bucketMs: null });
  near(pd.v[pd.v.length - 1], 122);
  // a Boolean live value is a state, never converted
  const bk = C.dataKeyOf('[default]B', 'default');
  st.ensure(bk, '[default]B', 'default');
  st.addLive(bk, { v: true, q: GOOD, t: 1000 });
  assert.equal(st.get(bk).live.v[0], 1);
});

test('SeriesStore: statistic aggregations by domain (Range / StdDev scale, Variance scale squared, counts untouched)', () => {
  const { C, NS } = load();
  const [f] = NS.units.normalize([C2F]);
  const st = new C.SeriesStore();
  const win = { start: 0, end: 120000, mode: 'aggregated', aggregation: 'MinMax', bucketMs: 60000, bucketTime: 'start' };
  const run = (agg, wpAgg) => {
    const dk = C.dataKeyOf('[default]T', agg);
    st.ensure(dk, '[default]T', agg);
    st.setUnit(dk, f);
    const wp = { status: 'ok', t: [0, 60000], v: [1, 2], shape: 'points', bucketMs: 60000 };
    if (wpAgg !== undefined) wp.aggregation = wpAgg;
    return st.applyFull(dk, wp, win).v;
  };
  nearAll(run('Average', 'Average'), [33.8, 35.6], 'Average');
  nearAll(run('MinMax', 'MinMax'), [33.8, 35.6], 'MinMax');
  nearAll(run('StdDev', 'StdDev'), [1.8, 3.6], 'StdDev');
  nearAll(run('Range', 'Range'), [1.8, 3.6], 'Range');
  nearAll(run('Variance', 'Variance'), [3.24, 6.48], 'Variance');
  for (const agg of ['Count', 'Sum', 'DurationOn', 'CountOff', 'PctGood']) nearAll(run(agg, agg), [1, 2], agg);
  // an answer that names no aggregation (or only the chart's value aggregation) keeps the pen's own statistic
  const st2 = new C.SeriesStore();
  const dk = C.dataKeyOf('[default]U', 'StdDev');
  st2.ensure(dk, '[default]U', 'StdDev');
  st2.setUnit(dk, f);
  nearAll(st2.applyFull(dk, { status: 'ok', t: [0], v: [1], shape: 'points', bucketMs: 60000 }, win).v, [1.8]);
  // the same StdDev pen drawn raw (query.mode raw) holds raw samples: the value map
  nearAll(st2.applyFull(dk, { status: 'ok', t: [0], v: [1] }, { start: 0, end: 1000, mode: 'raw', aggregation: 'MinMax', bucketMs: null }).v, [33.8]);
  // re-mapping follows the domain too
  const vk = C.dataKeyOf('[default]V', 'Variance');
  st2.ensure(vk, '[default]V', 'Variance');
  st2.applyFull(vk, { status: 'ok', t: [0], v: [2], aggregation: 'Variance', bucketMs: 60000 }, win);
  st2.setUnit(vk, f);
  nearAll(st2.get(vk).v, [6.48]);
  st2.setUnit(vk, null);
  nearAll(st2.get(vk).v, [2]);
});

// ---- Click To Graph Chart: engine ---------------------------------------------------------------------------------
async function flush() { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); }
function fakeClock(start) {
  let now = start, id = 0;
  const q = [];
  return {
    now: () => now,
    timers: {
      set(fn, ms) { const t = { id: ++id, at: now + Math.max(0, ms || 0), fn }; q.push(t); return t.id; },
      clear(i) { const k = q.findIndex((t) => t.id === i); if (k >= 0) q.splice(k, 1); },
    },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        await flush();
        q.sort((a, b) => a.at - b.at || a.id - b.id);
        const t = q[0];
        if (!t || t.at > target) break;
        q.shift(); now = t.at; t.fn();
      }
      now = target;
      await flush();
    },
  };
}
/** Fake /v2/history: one raw sample per second; every tag reads 20 (Booleans 1). */
function fakeRoute(clock) {
  const calls = [];
  const fn = (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ body, at: clock.now() });
    const now = clock.now();
    const end = Math.min(body.end, now);
    const json = {
      v: 2, ok: true, requestId: body.requestId, serverNow: now,
      window: { start: body.start, end, mode: 'raw', aggregation: body.aggregation, bucketMs: null, bucketTime: null, aligned: false, downgraded: false },
      pens: body.pens.map((p) => {
        const from = p.since != null && p.since >= body.start ? p.since + 1 : body.start;
        const t = [];
        for (let x = Math.ceil(from / S) * S; x < end; x += S) t.push(x);
        const val = /Run/.test(p.tagPath) ? 1 : 20;
        return { key: p.key, tagPath: p.tagPath, status: 'ok', t, v: t.map(() => val),
          anchor: p.since == null && body.includeAnchor ? { t: body.start - 500, v: val } : null, replaceFrom: null, downgraded: false, count: t.length };
      }),
    };
    return Promise.resolve({ status: 200, headers: { get: () => null }, text: () => Promise.resolve(JSON.stringify(json)) });
  };
  fn.calls = calls;
  return fn;
}
function penInfo(i, tagPath, meta) {
  return { key: 'p:' + i, source: 'pens', index: i, tagPath, name: tagPath.split('/').pop(), status: 'ok', meta, trendable: true };
}
function fakeSource(pens) {
  const ls = [];
  return {
    snap: { pens, trend: { group: null, paths: [], max: 32 }, limits: { maxPens: 32, minBucketMs: 100, maxConcurrentPerSession: 4 } },
    creds: { url: '/data/simpletagdisplay/v2/history', token: 'tok-1', expiresAt: 4102444800000 },
    state: { connected: true }, reason: null,
    staleReason() { return this.reason; },
    getCreds() { return this.creds; },
    renewToken() { return Promise.resolve(true); },
    on(fn) { ls.push(fn); return () => { const i = ls.indexOf(fn); if (i >= 0) ls.splice(i, 1); }; },
    emit(t, p) { ls.slice().forEach((f) => f(t, p)); },
  };
}
const META_C = { engUnit: '°C', engLow: 0, engHigh: 100, formatString: '#,##0.0', dataType: 'Float8' };
const META_F = { engUnit: '°F', engLow: 32, engHigh: 212, formatString: '#,##0.0', dataType: 'Float8' };
const META_B = { engUnit: '°C', engLow: 0, engHigh: 1, formatString: '', dataType: 'Boolean' };
const RAW_PROPS = (conv, pens) => ({
  pens: pens || [{ tagPath: '[default]CTG/Temp' }, { tagPath: '[default]CTG/TempF' }, { tagPath: '[default]CTG/Run' }],
  timeRange: { realtime: { value: 15, unit: 'minutes' }, refreshRate: 1000 },
  unitConversions: conv,
});

function setup(conv, propPens) {
  const { C, NS } = load();
  const clock = fakeClock(T0);
  const route = fakeRoute(clock);
  const queue = new C.HistoryQueue({ maxConcurrent: 2, now: clock.now, timers: clock.timers });
  const source = fakeSource([penInfo(0, '[default]CTG/Temp', META_C), penInfo(1, '[default]CTG/TempF', META_F), penInfo(2, '[default]CTG/Run', META_B)]);
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const engine = new C.ChartEngine({ id: 'c1', source, queue, now: clock.now, timers: clock.timers, document: doc, fetch: route,
    props: C.reduceProps(RAW_PROPS(conv, propPens)), timeZone: 'UTC', plotWidth: 1000 });
  return { C, NS, clock, route, source, engine };
}
const fullLoads = (route) => route.calls.filter((c) => c.body.pens.some((p) => p.since == null)).length;

test('engine: converted at ingest by each pen’s EngUnit; Booleans and other units untouched; live values too', async () => {
  const { C, clock, route, source, engine } = setup([C2F]);
  engine.start();
  await clock.advance(10);
  assert.equal(fullLoads(route), 1);
  const [temp, tempF, run] = engine.pens.map((p) => engine.store.get(p.dataKey));
  assert.ok(temp.v.length > 800);
  assert.ok(temp.v.every((x) => Math.abs(x - 68) < 1e-9), '20 degC shown as 68 degF');
  near(temp.anchor.v, 68);
  assert.ok(tempF.v.every((x) => x === 20), 'a degF tag has no matching entry');
  assert.ok(run.v.every((x) => x === 1), 'Boolean never converted');
  source.emit('values', { 'p:0': { v: 25, q: GOOD, t: clock.now() + 1 }, 'p:2': { v: true, q: GOOD, t: clock.now() + 1 } });
  near(temp.liveLatest.v, 77);
  assert.equal(run.liveLatest.v, 1);
  // render model: converted meta (display units), the tag's own meta kept, the conversion named
  const m = engine.model();
  assert.equal(m.pens[0].meta.engUnit, '°F');
  near(m.pens[0].meta.engLow, 32); near(m.pens[0].meta.engHigh, 212);
  assert.equal(m.pens[0].meta.tagEngUnit, '°C');
  assert.equal(m.pens[0].tagMeta.engUnit, '°C');
  assert.equal(m.pens[0].unit.kind, 'value');
  assert.equal(m.pens[1].unit, null);
  assert.equal(m.pens[2].unit, null, 'Boolean');
  assert.equal(m.pens[2].meta.engUnit, '°C');
  engine.dispose();
});

test('engine: a unitConversions change re-maps loaded data without a history request', async () => {
  const { C, clock, route, engine } = setup([C2F]);
  engine.start();
  await clock.advance(10);
  const temp = engine.store.get(engine.pens[0].dataKey);
  const loads = fullLoads(route);
  engine.setProps(C.reduceProps(RAW_PROPS([])));
  assert.equal(fullLoads(route), loads, 'no full or partial load');
  assert.ok(temp.v.every((x) => Math.abs(x - 20) < 1e-9), 'back in degC');
  assert.equal(engine.model().pens[0].meta.engUnit, '°C');
  engine.setProps(C.reduceProps(RAW_PROPS([C2K])));
  assert.ok(temp.v.every((x) => Math.abs(x - 293.15) < 1e-9), 'degC entry on a °C tag');
  assert.equal(engine.model().pens[0].meta.engUnit, 'K');
  await clock.advance(3 * S);
  assert.equal(fullLoads(route), loads, 'ticks only');
  assert.ok(temp.v.every((x) => Math.abs(x - 293.15) < 1e-9), 'ticks after the change arrive converted');
  engine.dispose();
});

test('engine: raw fetches (CSV export, brush statistics) come back in display units', async () => {
  const { clock, engine } = setup([C2F]);
  engine.start();
  await clock.advance(10);
  let res = null;
  engine.fetchRaw({ start: clock.now() - 2 * M, end: clock.now(), penKeys: ['p:0', 'p:1'] }).then((r) => { res = r; });
  for (let i = 0; i < 40 && !res; i++) await clock.advance(250);       // the request waits for its key's spacing
  assert.ok(res, 'fetchRaw settled');
  const byKey = Object.fromEntries(res.pens.map((x) => [x.key, x]));
  assert.ok(byKey['p:0'].v.length > 100);
  assert.ok(byKey['p:0'].v.every((x) => Math.abs(x - 68) < 1e-9));
  near(byKey['p:0'].anchor.v, 68);
  assert.ok(byKey['p:1'].v.every((x) => x === 20));
  engine.dispose();
});

test('PenVMs and automatic axes use the converted label, range and pattern', async () => {
  const { C, clock, engine } = setup([Object.assign({ decimals: 2 }, C2F)],
    [{ tagPath: '[default]CTG/Temp', units: 'deg C' }, { tagPath: '[default]CTG/TempF' }, { tagPath: '[default]CTG/Run' }]);
  engine.start();
  await clock.advance(10);
  const vmsOf = () => C.buildPens(engine.model().pens, engine.props);
  const vms = vmsOf();
  assert.equal(vms[0].units, '°F', 'to wins over pens[].units');
  assert.deepEqual(plain(vms[0].conversion), { from: '°C', to: '°F', kind: 'value', scale: 1.8, offset: 32 });
  assert.equal(vms[0].format, '#,##0.00');
  assert.equal(vms[1].units, '°F');
  assert.equal(vms[1].conversion, null);
  assert.equal(vms[2].units, '°C');
  C.assignAxes(vms, engine.props);
  assert.equal(vms[0].axisKey, vms[1].axisKey, 'the converted °C pen shares the °F axis');
  // without the conversion the two temperatures are on separate axes again
  engine.setProps(C.reduceProps(RAW_PROPS([], [{ tagPath: '[default]CTG/Temp', units: 'deg C' }, { tagPath: '[default]CTG/TempF' }, { tagPath: '[default]CTG/Run' }])));
  const plainVms = vmsOf();
  assert.equal(plainVms[0].units, 'deg C');
  assert.equal(plainVms[0].format, '#,##0.0');
  C.assignAxes(plainVms, engine.props);
  assert.notEqual(plainVms[0].axisKey, plainVms[1].axisKey);
  engine.dispose();
});

// ---- Click To Graph Chart: statistic pens, noHistory pens, out-of-bounds limits, the overview strip --------------
const T = '[default]CTG/Temp';
/** Each aggregation's constant answer (value aggregations and raw samples: 20). */
const AGG_V = { StdDev: 2, Range: 3, Variance: 4, Count: 7 };
/** Fake /v2/history that also answers aggregated requests: one row per bucket, each pen's aggregation named. */
function aggRoute(clock) {
  const calls = [];
  const fn = (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ body, at: clock.now() });
    const now = clock.now();
    const end = Math.min(body.end, now);
    const agg = body.mode === 'aggregated';
    const step = agg ? (body.bucketMs || 60000) : S;
    const json = {
      v: 2, ok: true, requestId: body.requestId, serverNow: now,
      window: { start: body.start, end, mode: body.mode, aggregation: body.aggregation, bucketMs: agg ? step : null,
        bucketTime: agg ? 'start' : null, aligned: false, downgraded: false },
      pens: body.pens.map((p) => {
        const from = p.since != null && p.since >= body.start ? p.since + 1 : body.start;
        const t = [];
        for (let x = Math.ceil(from / step) * step; x < end; x += step) t.push(x);
        const a = agg ? p.aggregation || body.aggregation : null;
        const val = a && AGG_V[a] != null ? AGG_V[a] : 20;
        return { key: p.key, tagPath: p.tagPath, status: 'ok', t, v: t.map(() => val), aggregation: a || undefined,
          bucketMs: agg ? step : undefined, anchor: null, replaceFrom: null, downgraded: false, count: t.length };
      }),
    };
    return Promise.resolve({ status: 200, headers: { get: () => null }, text: () => Promise.resolve(JSON.stringify(json)) });
  };
  fn.calls = calls;
  return fn;
}
/** An engine over aggRoute; `infos` = the gateway's pens (default: one °C pen per raw.pens entry, all on Temp). */
function setupAgg(raw, infos) {
  const { C, NS } = load();
  const clock = fakeClock(T0);
  const route = aggRoute(clock);
  const queue = new C.HistoryQueue({ maxConcurrent: 2, now: clock.now, timers: clock.timers });
  const source = fakeSource(infos || raw.pens.map((p, i) => penInfo(i, p.tagPath, META_C)));
  source.values = {};
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const engine = new C.ChartEngine({ id: 'c1', source, queue, now: clock.now, timers: clock.timers, document: doc, fetch: route,
    props: C.reduceProps(raw), timeZone: 'UTC', plotWidth: 1000 });
  const vms = () => C.buildPens(engine.model().pens, engine.props);
  return { C, NS, P: NS.chartPanels, clock, route, source, engine, vms };
}
const HOUR_AGG = { query: { mode: 'aggregated' }, timeRange: { realtime: { value: 60, unit: 'minutes' }, refreshRate: 0 } };

test('statistic pens: Engineering Low / High follow the pen’s own conversion (StdDev scale, Variance scale², Count none)', async () => {
  const raw = Object.assign({ unitConversions: [C2F], pens: [{ tagPath: T }, { tagPath: T, aggregation: 'StdDev' },
    { tagPath: T, aggregation: 'Variance' }, { tagPath: T, aggregation: 'Count' }] }, HOUR_AGG);
  const s = setupAgg(raw);
  s.engine.start();
  await s.clock.advance(10);
  const stored = s.engine.pens.map((p) => s.engine.store.get(p.dataKey).v[0]);
  near(stored[0], 68); near(stored[1], 3.6); near(stored[2], 12.96); near(stored[3], 7);
  const m = s.engine.model().pens;
  near(m[0].meta.engLow, 32); near(m[0].meta.engHigh, 212);
  // the limits are mapped like the values they are compared with (old: the value map, 32..212, for all three)
  near(m[1].meta.engLow, 0, 'StdDev'); near(m[1].meta.engHigh, 180, 'StdDev');
  near(m[2].meta.engLow, 0, 'Variance'); near(m[2].meta.engHigh, 324, 'Variance');
  assert.equal(m[3].unit, null, 'Count: not converted');
  assert.equal(m[3].meta.engHigh, 100, 'the tag’s own limits');
  const vms = s.vms();
  assert.deepEqual(vms.map((v) => v.units), ['°F', '°F', '°F', '°C']);
  assert.deepEqual(vms.map((v) => v.conversion && v.conversion.kind), ['value', 'delta', 'square', null]);
  s.engine.dispose();
});

test('a noHistory pen shows its live value converted under the converted label, whatever its aggregation', async () => {
  const raw = { unitConversions: [C2F], pens: [{ tagPath: T }, { tagPath: '[default]CTG/TempNH', aggregation: 'Count' }],
    timeRange: { realtime: { value: 15, unit: 'minutes' }, refreshRate: 1000 } };
  const s = setupAgg(raw, [penInfo(0, T, META_C),
    { key: 'p:1', source: 'pens', index: 1, tagPath: '[default]CTG/TempNH', name: 'TempNH', status: 'noHistory', meta: META_C, trendable: false }]);
  s.engine.start();
  await s.clock.advance(10);
  const val = { v: 25, q: GOOD, t: s.clock.now() };
  s.source.values['p:1'] = val;
  s.source.emit('values', { 'p:1': val });
  near(s.engine.current('p:1').v, 77, 'the live value converted');
  assert.equal(s.vms()[1].units, '°F', 'and labelled so (old: °C, the Count rule, over a converted 77)');
  s.engine.setProps(s.C.reduceProps(Object.assign({}, raw, { unitConversions: [] })));
  assert.equal(s.engine.current('p:1').v, 25);
  assert.equal(s.vms()[1].units, '°C');
  s.engine.dispose();
});

test('display.states.outOfBounds low / high are in the tag’s units (like Display Template bounds) and drawn converted like the pen', async () => {
  const oob = (o) => ({ states: { outOfBounds: Object.assign({ enabled: true, source: 'manual' }, o) } });
  const pens = [
    { tagPath: T, display: oob({ high: 25 }) },                              // 25 °C = 77 °F
    { tagPath: T, display: oob({ source: 'engineering', low: 10 }) },       // 10 °C = 50 °F; EngHigh 100 °C = 212 °F
    { tagPath: T, aggregation: 'StdDev', display: oob({ high: 2 }) },        // a spread: 2 °C = 3.6 °F
    { tagPath: T, aggregation: 'Count', display: oob({ high: 5 }) },         // a count: never converted
  ];
  const raw = Object.assign({ unitConversions: [C2F], pens }, HOUR_AGG);
  const s = setupAgg(raw);
  s.engine.start();
  await s.clock.advance(10);
  const lim = (vms) => vms.map((v) => v.states.oob && [v.states.oob.low, v.states.oob.high]);
  const conv = s.vms();
  const got = lim(conv);
  [[null, 77], [50, 212], [null, 3.6], [null, 5]].forEach(([lo, hi], i) => {
    if (lo == null) assert.equal(got[i][0], null, 'low ' + i); else near(got[i][0], lo, 'low ' + i);
    near(got[i][1], hi, 'high ' + i + ' (old: the typed number taken as display units)');
  });
  // the settings panel's "Limits in use" follows the same rule
  conv.forEach((vm) => {
    const p = s.P.oobLimits(vm.display.states.outOfBounds, vm.meta, vm.conversion);
    assert.deepEqual(plain(p), { low: vm.states.oob.low, high: vm.states.oob.high });
  });
  // one PLC limit bound to a Display Template's bounds.high and to this pen: the same number on both
  const dt = s.NS.dt.resolve(cfgOf(s.NS, { unitConversions: [C2F], bounds: { enabled: true, high: 25 } }), D(snapC()), ENV);
  near(dt.bounds.high, conv[0].states.oob.high, 'DT and chart agree');
  // without a conversion the limits are used as typed
  s.engine.setProps(s.C.reduceProps(Object.assign({}, raw, { unitConversions: [] })));
  assert.deepEqual(lim(s.vms()), [[null, 25], [10, 100], [null, 2], [null, 5]]);
  s.engine.dispose();
});

test('range selector (realtime): a unitConversions change re-maps the strip’s rows in place, never mixed with the live tail', async () => {
  const raw = Object.assign({ unitConversions: [], pens: [{ tagPath: T }], rangeSelector: { visible: true } }, HOUR_AGG);
  const s = setupAgg(raw);
  const { C, engine, clock } = s;
  engine.start();
  await clock.advance(10);
  // the real RangeSelector over the real engine; only the timer and the uPlot instance are stubs
  const vm = { key: 'p:0', tagPath: T, aggregation: 'MinMax', drawable: true, status: 'ok', visible: true, isBool: false };
  const rs = new C.RangeSelector({ engine, reducedProps: () => engine.props, penVMs: () => [vm], rangeSelectorShown: () => true });
  rs.el = {};
  rs._width = () => 600;
  rs._schedule = () => {};
  rs.update = () => {};
  rs._fetch();
  await clock.advance(1000);
  assert.ok(rs.data && rs.data.pens['p:0'] && rs.data.pens['p:0'].v.length > 10, 'the strip loaded');
  // a live sample after the history: the strip's live tail (20 °C, like the history)
  const live = { v: 20, q: GOOD, t: clock.now() + 1 };
  s.source.emit('values', { 'p:0': live });
  let drawn = null;
  rs.u = { setData: (d) => { drawn = d; }, setScale() {}, redraw() {}, bbox: { width: 600 }, pxRatio: 1, over: { clientWidth: 600 }, data: [[]] };
  rs.pens = [vm];
  const flat = () => drawn[1].filter((y) => y != null).every((y) => y === drawn[1].find((x) => x != null));
  rs._setData(true);
  assert.ok(flat(), 'one value, one level');
  const requests = engine.metrics.overviewRequests;
  const sig = rs._fetchSig();
  // switch to °F: the plots' data (the live tail) is re-mapped by the store, the strip's rows here
  engine.setProps(C.reduceProps(Object.assign({}, raw, { unitConversions: [C2F] })));
  near(engine.store.get(engine.pens[0].dataKey).live.v.slice(-1)[0], 68);
  rs._setData(false);
  assert.ok(rs.data.pens['p:0'].v.every((x) => Math.abs(x - 68) < 1e-9), 'the strip rows in °F');
  assert.ok(flat(), 'rows and live tail in one unit (old: 20 °C rows joined with a 68 °F tail)');
  assert.equal(engine.metrics.overviewRequests, requests, 'no new overview request');
  assert.equal(rs._fetchSig(), sig, 'and none planned');
  engine.setProps(C.reduceProps(raw));
  rs._setData(false);
  assert.ok(rs.data.pens['p:0'].v.every((x) => Math.abs(x - 20) < 1e-9), 'back in °C');
  assert.ok(flat());
  rs.disposed = true;
  engine.dispose();
});
