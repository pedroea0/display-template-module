// =============================================================================
// dt-setpoint-dialog.test.mjs — Display Template setpoint dialog: request ids,
// write blocks and overlay event isolation
// =============================================================================
// keepsRequestId: the dialog reuses a dt.write request id ONLY after
//   CLIENT_TIMEOUT (the gateway's outcome may still be pending). After any reply
//   from the gateway, a gateway TIMEOUT included (the idempotency cache stores
//   TIMEOUT too), the id is dropped, so a retry is a new attempt and not the
//   gateway's cached failure.
// OVERLAY_STOP_EVENTS: the overlay host stops every bubbling React event that
//   ctg-common's portal guard leaves out (against ancestor DOM scripts).
// dialogBlock: why Write is off in an open dialog. "The tag or permissions
//   changed…" only when the dialog's own target is gone; advisory capability
//   reasons show their own text (they can clear by themselves).
// =============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEnv } from './_stubs.mjs';

function load() {
  const env = createEnv();
  env.load('ctg-common.js');
  env.load('display-template.js');
  return { NS: env.window.__CTG, env };
}
function tree(obj) {
  return { read(p) { let v = obj; for (const k of String(p).split('.')) { if (v == null || typeof v !== 'object') return undefined; v = v[k]; } return v; } };
}
const GOOD = { code: 192, name: 'Good', level: 'good' };
const cap = (allowed, reason = null) => ({ allowed, reason });
function snapSp(over = {}) {
  return Object.assign({
    status: 'ok', tagPath: '[default]CTG/DT_SP', tagName: 'DT_SP',
    value: { v: 75, t: 1, type: 'Float8', q: GOOD },
    meta: { engUnit: 'degF', engLow: 0, engHigh: 100, formatString: '#,##0.0', dataType: 'Float8', canWrite: true, readOnly: false, tagType: 'AtomicTag' },
    history: { available: true, enabled: true, provider: 'Core Historian', reason: 'ok' },
    alarms: { live: true, hasActive: false, hasUnacked: false, highestActivePriority: null, highestUnackedPriority: null, limits: { low: null, high: null } },
    capabilities: { write: Object.assign(cap(true), { audit: 'profile' }), configEdit: cap(true), trend: cap(true), changeHistory: cap(true) },
    trend: { group: 'default', trending: false, count: 0, max: 32 },
    writeLimits: { low: 0, high: 100, inclusive: true, source: 'eng' },
  }, over);
}
const withWrite = (w) => snapSp({ capabilities: Object.assign({}, snapSp().capabilities, { write: w }) });
const D = (snap, extra = {}) => Object.assign({ snap, stale: false, staleReason: null, phase: 'ready' }, extra);
const ENV = { locale: 'en-US', timeZone: 'UTC', canInteract: true, designMode: false, designer: false, frameBlocked: false };
const PATH = '[default]CTG/DT_SP';

test('keepsRequestId: only a client-side timeout keeps the request id for a retry', () => {
  const { NS } = load();
  assert.equal(NS.dt.keepsRequestId('CLIENT_TIMEOUT'), true);
  for (const code of ['TIMEOUT', 'AUDIT_UNAVAILABLE', 'WRITE_FAILED', 'BAD_QUALITY', 'BUSY', 'RATE_LIMITED', 'OUT_OF_RANGE', 'INVALID_VALUE',
    'STEP_TOO_LARGE', 'STALE_TARGET', 'FORBIDDEN_ROLE', 'WRITE_DENIED', 'INTERNAL', 'MODULE_STOPPING', 'DISCONNECTED', 'DETACHED',
    undefined, null, '']) {
    assert.equal(NS.dt.keepsRequestId(code), false, String(code));
  }
});

test('dialogBlock: target changes vs advisory capability reasons', () => {
  const { NS } = load();
  const cfg = NS.dt.makeReducer()(tree({ tagPath: PATH, setpoint: { enabled: true } }));
  const b = (snap, extra = {}, c = cfg, path = PATH, env = ENV) => NS.dt.dialogBlock(c, D(snap, extra), env, path);
  const CHANGED = 'The tag or permissions changed while this dialog was open. Close and try again.';
  assert.equal(b(snapSp()), '', 'writable');
  // the dialog's own target is gone
  assert.equal(b(snapSp(), {}, cfg, '[default]CTG/Other'), CHANGED, 'other tag');
  assert.equal(b(null), CHANGED, 'no snapshot');
  assert.equal(b(snapSp(), {}, NS.dt.makeReducer()(tree({ tagPath: PATH, setpoint: { enabled: false } }))), CHANGED, 'setpoint off');
  assert.equal(b(snapSp(), {}, NS.dt.makeReducer()(tree({ tagPath: PATH, enabled: false, setpoint: { enabled: true } }))), CHANGED, 'component off');
  // connection
  assert.equal(b(snapSp(), { stale: true, staleReason: 'disconnected' }), 'Not connected');
  // advisory reasons: their own text, never "changed"
  const own = (reason) => b(withWrite(cap(false, reason)));
  assert.equal(own('READ_ONLY'), 'This tag is read-only.');
  assert.equal(own('FORBIDDEN_ROLE'), "You don't have permission to change this value.");
  assert.equal(own('WRITE_DENIED'), "This tag's write permissions do not include you.");
  for (const r of ['BAD_QUALITY', 'LIMITS_UNAVAILABLE', 'AUDIT_UNAVAILABLE', 'AUTH_REQUIRED']) {
    const txt = own(r);
    assert.ok(txt && txt !== CHANGED, r + ' → ' + txt);
    assert.equal(txt, NS.dt.errText({ code: r }), r);
  }
  // a bad-quality dip on the value itself (capability still allowed)
  assert.equal(b(snapSp({ value: { v: 1, type: 'Float8', q: { level: 'bad', name: 'Bad' } } })), NS.dt.errText({ code: 'BAD_QUALITY' }));
  // and it clears by itself: back to '' once the reason is gone
  assert.equal(b(withWrite(Object.assign(cap(true), { audit: 'profile' }))), '');
});

test('OVERLAY_STOP_EVENTS: every bubbling React event outside ctg-common GUARD_EVENTS is stopped at the overlay host', () => {
  const { NS } = load();
  const set = new Set(NS.dt.OVERLAY_STOP_EVENTS);
  for (const n of ['onMouseMove', 'onMouseOver', 'onMouseOut', 'onPointerMove', 'onPointerOver', 'onPointerOut', 'onPointerCancel',
    'onKeyPress', 'onTouchMove', 'onTouchCancel', 'onInput', 'onChange', 'onSelect', 'onBeforeInput', 'onCopy', 'onCut', 'onPaste',
    'onDrag', 'onDragStart', 'onDrop', 'onAuxClick', 'onCompositionEnd', 'onSubmit',
    // the GUARD_EVENTS themselves too (defence in depth)
    'onClick', 'onMouseDown', 'onMouseUp', 'onPointerDown', 'onPointerUp', 'onContextMenu', 'onDoubleClick', 'onKeyDown', 'onKeyUp',
    'onFocus', 'onBlur', 'onWheel', 'onTouchStart', 'onTouchEnd']) {
    assert.ok(set.has(n), n);
  }
  // enter/leave are not bubbled by React: stopPropagation cannot cover them, so they are not listed
  for (const n of ['onMouseEnter', 'onMouseLeave', 'onPointerEnter', 'onPointerLeave']) assert.ok(!set.has(n), n);
  assert.equal(set.size, NS.dt.OVERLAY_STOP_EVENTS.length, 'no duplicates');
});

// ---- unitConversions ------------------------------------------------------------------------------------------------
// snapSp is in degF; the display shows °C.
const F2C = { from: '°F', to: '°C', scale: 5 / 9, offset: -160 / 9 };
const cfgSp = (NS, props) => NS.dt.makeReducer()(tree(Object.assign({ tagPath: PATH }, props)));
function findAll(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
  if (pred(node)) out.push(node);
  findAll(node.children, pred, out);
  if (node.props) findAll(node.props.children, pred, out);
  return out;
}

test('writeGuard: capability and quality refusals come before UNIT_CONVERTED, so a user who cannot write is told why', () => {
  const { NS } = load();
  const sp = { setpoint: { enabled: true } };
  const conv = cfgSp(NS, Object.assign({ unitConversions: [F2C] }, sp));
  const plainCfg = cfgSp(NS, sp);
  const g = (cfg, snap, env = ENV) => NS.dt.writeGuard(cfg, D(snap), env);
  assert.equal(g(conv, snapSp()).code, 'UNIT_CONVERTED', 'a writer: the conversion is the reason');
  for (const r of ['FORBIDDEN_ROLE', 'AUTH_REQUIRED', 'WRITE_DENIED', 'READ_ONLY', 'LIMITS_UNAVAILABLE']) {
    const x = g(conv, withWrite(cap(false, r)));
    assert.equal(x.code, r, r + ' (was UNIT_CONVERTED: "switch back to °F", which would not let them write either)');
    assert.equal(x.text, g(plainCfg, withWrite(cap(false, r))).text, r + ': the same text as without a conversion');
  }
  assert.equal(g(conv, snapSp({ capabilities: Object.assign({}, snapSp().capabilities, { write: undefined }) })).code, 'LOADING');
  const bad = snapSp({ value: { v: 75, t: 1, type: 'Float8', q: { code: 12, name: 'Bad', level: 'bad' } } });
  assert.equal(g(conv, bad).code, 'BAD_QUALITY');
  // the dialog and the menu show the same reason
  assert.equal(NS.dt.dialogBlock(conv, D(withWrite(cap(false, 'FORBIDDEN_ROLE'))), ENV, PATH), "You don't have permission to change this value.");
  // Designer preview: the viewer's own refusals are ignored there, the conversion still greys the field out
  const PREVIEW = Object.assign({}, ENV, { canInteract: false });
  assert.equal(g(conv, withWrite(cap(false, 'FORBIDDEN_ROLE')), PREVIEW).code, 'UNIT_CONVERTED');
  assert.equal(g(conv, snapSp({ capabilities: Object.assign({}, snapSp().capabilities, { write: undefined }) }), PREVIEW).code, 'UNIT_CONVERTED');
  assert.equal(g(plainCfg, withWrite(cap(false, 'FORBIDDEN_ROLE')), PREVIEW).code, null);
});

test('options while converted: unlabelled numbers name the tag’s units; labels, strings and Booleans unchanged', () => {
  const { NS } = load();
  const options = [{ value: 70 }, { value: 75, label: 'Comfort' }, { value: '80' }, { value: 'eco' }];
  const conv = cfgSp(NS, { unitConversions: [F2C], setpoint: { enabled: true, options } });
  const plainCfg = cfgSp(NS, { setpoint: { enabled: true, options } });
  const labels = (cfg, snap = snapSp()) => [...NS.dt.choiceOptions(cfg, 'options', snap)].map((o) => o.label);   // (another realm's array)
  assert.deepEqual(labels(conv), ['70 degF', 'Comfort', '80 degF', 'eco'], 'a bare 70 would read as 70 °C');
  assert.deepEqual(labels(plainCfg), ['70', 'Comfort', '80', 'eco']);
  assert.deepEqual(labels(conv, snapSp({ meta: Object.assign({}, snapSp().meta, { engUnit: 'kPa' }) })), ['70', 'Comfort', '80', 'eco'], 'no entry for the tag');
  assert.deepEqual(labels(conv, snapSp({ value: { v: 'a', t: 1, type: 'String', q: GOOD }, meta: Object.assign({}, snapSp().meta, { dataType: 'String' }) })),
    ['70', 'Comfort', '80', 'eco'], 'a String tag shows no converted value');
  assert.deepEqual(labels(conv, null), ['70', 'Comfort', '80', 'eco'], 'no snapshot yet');
  // units.text names the tag's own units
  assert.equal(labels(cfgSp(NS, { unitConversions: [F2C], units: { text: '°F' }, setpoint: { enabled: true, options } }))[0], '70 °F');
  // the value shown from the same list (states.useSetpointOptions) and the setpoint dialog's buttons agree
  assert.equal(NS.dt.resolve(conv, D(snapSp({ value: { v: 70, t: 1, type: 'Float8', q: GOOD } })), ENV).valueText, '70 degF');
  const dlg = new NS.dt.DtSetpointDialog({ cfg: conv, d: D(snapSp({ value: { v: 70, t: 1, type: 'Float8', q: GOOD } })), env: ENV,
    vm: { labelText: 'SP', tagName: 'DT_SP', valueText: '70', unitsText: '', qLevel: 'good' }, target: { tagPath: PATH },
    submit: () => ({ promise: new Promise(() => {}) }), onClose() {} });
  const choice = findAll(dlg.render(), (n) => n.props && Array.isArray(n.props.options))[0];
  assert.ok(choice, 'the option buttons');
  assert.deepEqual([...choice.props.options].map((o) => o.label), ['70 degF', 'Comfort', '80 degF', 'eco']);
});

test('Change History notes that its values are in the tag’s own units while the display converts them', () => {
  const { NS } = load();
  const dlg = (cfg) => {
    const x = new NS.dt.DtHistoryDialog({ env: { timeZone: 'UTC' }, vm: { labelText: 'SP' }, target: { tagPath: PATH }, cfg, d: D(snapSp()),
      onClose() {}, query: () => new Promise(() => {}) });
    x.state = { loading: false, error: null, rows: [{ t: 1, user: 'operator', value: '75 (was 70) [ui=popup]', status: 'Good', action: 'tag write' }] };
    return findAll(x.render(), (n) => n.props && n.props['data-dt-converted']);
  };
  const note = dlg(cfgSp(NS, { unitConversions: [F2C], menu: { changeHistory: { enabled: true } } }));
  assert.equal(note.length, 1);
  assert.match(String(note[0].children[0]), /tag’s own units \(°F\)/);
  assert.equal(dlg(cfgSp(NS, { menu: { changeHistory: { enabled: true } } })).length, 0, 'no note without a conversion');
});
