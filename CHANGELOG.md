# Changelog

## 2.2.0 (2026-12-09)

- **Unit conversion (both components).** New prop `unitConversions`: a list of `{from, to, scale, offset, format,
  decimals}` entries that shows tags in other units, e.g. a per-user °C / °F choice bound to a session property. It is
  display only; tags, history, writes and Tag Configuration stay in the tag's units. See
  [Unit conversion](docs/user-guide/unit-conversion.md).
  - Display Template: converts the value, the units label, bounds and alarm thresholds. Typed numeric setpoint entry is
    off while a conversion applies (the menu says why); Boolean, option-list and String writes are unchanged. New root
    class `dt--converted`.
  - Click To Graph Chart: converts history, live values, axes, X-Trace, pen table and brush statistics, CSV and PNG.
    Automatic axes group by the converted label. Range and StdDev scale without offset, Variance by scale squared;
    Count, Sum, Duration, CountOn / Off and Pct aggregations are not converted. A change re-maps the loaded data
    without a reload.
- No gateway or security change: views without `unitConversions` behave as in 2.1.0.

## 2.1.0 (2026-12-08)

- **Scripting functions.** `system.ctg.trendAdd`, `trendRemove`, `trendClear` and `getTrendList` work on a Perspective
  session's trend list from Perspective scripts, WebDev and gateway scripts. See
  [Scripting functions](docs/user-guide/scripting.md).
- Development signing certificate renewed (valid until 2031-12-07).

## 2.0.0 (2026-10-13)

- New major version: props changed shape. See [Upgrading from 1.x](docs/user-guide/upgrading-from-v1.md).
