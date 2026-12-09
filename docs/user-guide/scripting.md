<!-- nav:top -->

[Docs home](../README.md) › [User Guide](README.md) › **Scripting functions**

<!-- /nav:top -->

# Scripting functions

Since 2.1.0 the module adds `system.ctg`: four functions that work on a Perspective session's **trend list**, the same
list the Display Template's **Trend Tag** fills. A script can put a tag on the user's charts without a Display Template:
from a button, a table row, a custom component, or a page in another web app embedded in the session (WebDev).

**On this page**

- [Where they run](#where-they-run)
- [The functions](#the-functions)
- [The result dictionary](#the-result-dictionary)
- [Rules: the same as Trend Tag](#rules-the-same-as-trend-tag)
- [Examples](#examples)

---

## Where they run

**Gateway scope** only: Perspective scripts (component events, message handlers, session events), WebDev resources,
gateway event scripts and tag event scripts. They are not available in Vision clients or the Designer's Script Console.

The functions need a Perspective session. In a **Perspective script** they use the session the script runs in, like
`system.perspective.*`. **Anywhere else** pass `sessionId`: the session's `session.props.id`, or the `id` of an entry of
`system.perspective.getSessionInfo()`.

## The functions

| Function | Does |
|---|---|
| `system.ctg.trendAdd(tagPath, trendGroup="default", sessionId=None)` | Adds the tag to the trend group. Every Click To Graph Chart of the session that shows the group gets the pen, with its history and live value. |
| `system.ctg.trendRemove(tagPath, trendGroup="default", sessionId=None)` | Takes the tag off the trend group. Any spelling of the same tag works. |
| `system.ctg.trendClear(trendGroup="default", sessionId=None)` | Empties the trend group. |
| `system.ctg.getTrendList(trendGroup="default", sessionId=None)` | Returns the full tag paths on the trend group, in the order they were added. An unknown session gives an empty list. |

- `tagPath` without `[provider]` uses the project's default tag provider.
- `trendGroup`: blank or `None` is `"default"`. Characters other than letters, digits, `_`, `.` and `-` become `_`, as
  for the components' `trendGroup` prop.
- Keyword arguments work as usual: `system.ctg.trendAdd(path, sessionId=sid)`.
- A missing `tagPath`, a malformed `sessionId`, or no `sessionId` outside a Perspective script raises `ValueError`.
  Everything else answers with a result.

## The result dictionary

`trendAdd`, `trendRemove` and `trendClear` return a dictionary:

| Key | Value |
|---|---|
| `ok` | `True` when the list is as asked (also for `ALREADY` and `NOT_IN_LIST`) |
| `result` | `ADDED`, `ALREADY`, `REMOVED`, `NOT_IN_LIST`, `CLEARED`, or why the call failed (below) |
| `message` | a short English sentence for a log line or a toast |
| `tagPath` | the full tag path (`trendAdd`, `trendRemove`) |
| `group` | the trend group used |
| `count` | tags on the group after the call (`-1` when no session was found) |
| `max` | `ctg.trend.maxPens` |
| `removed` | tags removed (`trendClear`) |

| `result` when `ok` is False | Meaning |
|---|---|
| `SESSION_NOT_FOUND` | no running Perspective session has this id |
| `MODULE_STOPPING` | the module is restarting |
| `NO_TAG_PATH`, `INVALID_PATH`, `PROVIDER_UNRESOLVED` | the path could not be used |
| `OUT_OF_SCOPE` | the provider is in `ctg.read.deniedProviders` (`[System]` by default) |
| `TAG_NOT_FOUND`, `ACCESS_DENIED` | the tag does not exist, or the session's user may not read it |
| `UNSUPPORTED_TYPE`, `NO_HISTORY` | only numeric and Boolean tags with history can be trended |
| `TREND_LIST_FULL` | the group already holds `ctg.trend.maxPens` tags, or the session has `ctg.trend.maxGroupsPerSession` groups |
| `TIMEOUT`, `INTERNAL` | the tag read did not answer within `ctg.read.timeoutMs`, or failed (see the gateway log) |

## Rules: the same as Trend Tag

`trendAdd` applies the checks of **Trend Tag** with the **session's user**, not the gateway's: the tag is read once
with that user's security context, so a script cannot put a tag on a user's chart that the user could not trend
themselves. The list is the same list: it is cleared when the session ends or its user changes
(`ctg.trend.clearOnUserChange`), and each chart still applies its own [read scope](components/ctg-chart/README.md#read-scope-which-tags-a-chart-may-read)
when it draws the pens. `trendRemove` and `trendClear` need no tag read.

## Examples

A button on a Perspective view (the running session is used):

```python
def runAction(self, event):
    r = system.ctg.trendAdd("[default]Area1/Tank1/Level")
    if not r["ok"]:
        system.perspective.print(r["message"])
```

A WebDev `doPost` resource that a page embedded in the session calls with the session id it was given:

```python
def doPost(request, session):
    body = request["postData"]
    r = system.ctg.trendAdd(body["tagPath"], sessionId=body["sessionId"])
    return {"json": {"ok": r["ok"], "result": r["result"]}}
```

Check the session id against `system.perspective.getSessionInfo()` (and the caller's user) before you act on it: a
WebDev resource is reachable by anyone who can reach the gateway.

<!-- nav:bottom -->

---

← Previous: [Events](components/ctg-chart/events.md) · [Back to index](README.md) · Next: [Gateway settings](gateway-settings.md) →

<!-- /nav:bottom -->
