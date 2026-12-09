<!-- nav:top -->

[Docs home](../README.md) › [User Guide](README.md) › **Unit conversion**

<!-- /nav:top -->

# Unit conversion

Since 2.2.0 both components take a `unitConversions` prop that shows tags in other units, for example a per-user °C /
°F choice. It is **display only**: the tags, the historian, every write, the audit trail and Tag Configuration stay in
the tag's own units. Nothing on the gateway changes.

```json
"unitConversions": [
  { "from": "°C", "to": "°F", "scale": 1.8, "offset": 32, "decimals": 1 }
]
```

| Field | Meaning |
|---|---|
| `from` | the tag Engineering Units the entry applies to (required) |
| `to` | the units label shown for converted values; empty = no label |
| `scale`, `offset` | shown = value × `scale` + `offset`; `scale` must be greater than 0 |
| `format`, `decimals` | optional number pattern or fixed decimals for converted values; empty = the usual pattern |

Property tables: [Display Template](components/display-template/properties.md#unit-conversion),
[Click To Graph Chart](components/ctg-chart/properties.md#unit-conversion).

## Binding it to a user setting

`unitConversions` is not a security prop, so it may be bound to anything. A common setup keeps the user's choice in
a session custom property (here `session.custom.tempUnit`, `"C"` or `"F"`) and builds the list with a script transform
on a property binding:

```python
# Property binding: session.custom.tempUnit, script transform
def transform(self, value, quality, timestamp):
    if value == "F":
        return [{"from": u"\u00b0C", "to": u"\u00b0F", "scale": 1.8, "offset": 32}]
    return []
```

Put the same binding on every Display Template and chart (or on a view custom property they read). Changing the
session property updates every open display and chart at once: the chart re-maps the values it already holds, with no
reload and no new history request.

## Which tags convert

- The first entry whose `from` equals the tag's Engineering Units (EngUnit), compared after trimming. The common degree
  spellings count as one unit: `°C`, `℃`, `ºC`, `degC` and `deg C` (any case), and the same for F. Other units must
  match exactly.
- A tag with no Engineering Units never converts, so set EngUnit on the tags you want converted.
- Boolean tags never convert. Neither do String values or state labels (`states.boolean`, `states.options`).
- An entry without `from`, or with a `scale` that is not a number greater than 0, or an `offset` that is not a finite
  number, is ignored as a whole. A broken binding therefore never relabels a value without converting it.
- When a conversion applies, `to` is the label, over `units.text` (Display Template) and `pens[].units` /
  `trendPens.overrides[].units` (chart), which name the tag's own units.

## Display Template

The value, the units label, `bounds.low` / `high` and the alarm thresholds are all converted, so they are compared in
one unit. `bounds.low` / `high`, alarm limits and Engineering Low / High are read in the tag's units (where they come
from) and converted for display. `bounds.compareDisplayed` compares the rounded converted value.

**Setpoints.** While a conversion applies, typed numeric entry (popup, direct and protected; Integer and Float tags) is
off and the menu shows why: the operator would type in the display units while the limits, the step guard and the
write itself are in the tag's units. Converting the entry back would write a rounded number the operator never typed,
and the limits would be shown in one unit and checked in another. Switch the display back to the tag's units to write.
Boolean, option-list and String writes are not affected: they never write a converted number.

**Tag Configuration** shows and edits the tag's own Engineering Units, Low and High, with a note that the display
shows converted units. The root gets the class `dt--converted` while a conversion applies.

## Click To Graph Chart

Each pen uses the entry of its tag's EngUnit, for configured pens and trend-list pens alike. Values are converted once,
where they enter the browser (history, chunks, live values, anchors, raw fetches, the overview strip), so the axes,
X-Trace, the pen table (Current, Min, Max, Avg), range brush statistics, CSV and PNG all show converted numbers.
Automatic axes group pens by the converted label, so a °F pen and a °C pen are on separate axes.

Aggregated pens convert according to what their numbers are:

| Aggregation | Conversion |
|---|---|
| raw, LastValue, SimpleAverage, Average, Minimum, Maximum, MinMax | value × scale + offset |
| Range, StdDev (differences) | value × scale, no offset |
| Variance (squared units) | value × scale² |
| Count, Sum, CountOn / CountOff, DurationOn / DurationOff, PctGood / PctBad | not converted; the tag's units label stays |

A bucket Sum would need its sample count to apply the offset, so it is not converted.

Numbers you type into the chart are in **display units**: `axes[].range.min` / `max`,
`plots[].markers[].value` / `min` / `max` and `display.states.outOfBounds.low` / `high`. Values the chart takes from
the tag (Engineering Low / High for `range.mode: "engineering"` and `outOfBounds.source: "engineering"`) are converted.
If a view switches units, bind the manual ranges and markers to the same setting, or use engineering ranges.

<!-- nav:bottom -->

---

← Previous: [Scripting functions](scripting.md) · [Back to index](README.md) · Next: [Gateway settings](gateway-settings.md) →

<!-- /nav:bottom -->
