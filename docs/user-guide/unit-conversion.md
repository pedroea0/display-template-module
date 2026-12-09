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
session property updates every open display and chart at once: the chart re-maps the values it already holds (plots,
live values and the overview strip), with no reload and no new history request. Only exact range brush statistics are
fetched again (one raw request for the selected brush), because their raw samples were converted with the old entry.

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

- A refusal that has nothing to do with units comes first: a user without write permission, a read-only tag, missing
  capabilities or Bad quality show that reason, not the unit one (switching units would not let them write either).
- An inline numeric editor that is open when a conversion starts to apply (the user switches units while typing) closes,
  with the reason in a bubble: its text was typed against the tag's units.
- Option buttons and lists (`setpoint.options`) write their values as they are, in the tag's units. While a conversion
  applies, an option without a `label` shows its number with the tag's units (for example `22 °C` on a display that
  shows °F), and so does the value when `states.useSetpointOptions` shows it by that option. Give the options labels
  to choose the wording yourself.

**Tag Configuration** shows and edits the tag's own Engineering Units, Low and High, with a note that the display
shows converted units. **Change History** lists what was written, in the tag's own units, and says so while a
conversion applies. The root gets the class `dt--converted` while a conversion applies.

## Click To Graph Chart

Each pen uses the entry of its tag's EngUnit, for configured pens and trend-list pens alike. Values are converted once,
where they enter the browser (history, chunks, live values, anchors, raw fetches, the overview strip), so the axes,
X-Trace, the pen table (Current, Min, Max, Avg), range brush statistics, CSV and PNG all show converted numbers.
Automatic axes group pens by the converted label, so a °F pen and a °C pen are on separate axes. Exactly the numbers
shown under a pen's label are converted: a statistic pen that keeps the tag's units label (Count, Sum, …) also gets
its raw samples (raw CSV export) in the tag's units, and a pen without history shows its live value converted under
the converted label.

Aggregated pens convert according to what their numbers are:

| Aggregation | Conversion |
|---|---|
| raw, LastValue, SimpleAverage, Average, Minimum, Maximum, MinMax | value × scale + offset |
| Range, StdDev (differences) | value × scale, no offset |
| Variance (squared units) | value × scale² |
| Count, Sum, CountOn / CountOff, DurationOn / DurationOff, PctGood / PctBad | not converted; the tag's units label stays |

A bucket Sum would need its sample count to apply the offset, so it is not converted. A pen's Engineering Low / High
are converted the same way as its values (a StdDev pen: × scale), so engineering ranges and limits stay comparable.

Pen limits are in the **tag's units**, like the Display Template's `bounds.low` / `high`:
`display.states.outOfBounds.low` / `high` are converted like the pen's values, so the same PLC limit can be bound to a
Display Template and to a chart pen and both show it at the same place. The settings panel says so under the limits
and shows the converted limits in use. Values the chart takes from the tag (Engineering Low / High for
`range.mode: "engineering"` and `outOfBounds.source: "engineering"`) are converted too.

Axis ranges and markers are in **display units**: `axes[].range.min` / `max` and `plots[].markers[].value` / `min` /
`max` describe the plot itself, so they are not converted. If a view switches units, bind them to the same setting, or
use engineering ranges.

<!-- nav:bottom -->

---

← Previous: [Scripting functions](scripting.md) · [Back to index](README.md) · Next: [Gateway settings](gateway-settings.md) →

<!-- /nav:bottom -->
