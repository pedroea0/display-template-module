package com.example.simpletagdisplay.gateway.ops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicInteger;

import com.example.simpletagdisplay.gateway.ModuleSettings;
import com.example.simpletagdisplay.gateway.security.FloorPolicy;
import com.example.simpletagdisplay.gateway.security.UserContext;
import com.example.simpletagdisplay.gateway.tags.HistoryAvailability;
import com.example.simpletagdisplay.gateway.tags.TagMetaReader;
import com.example.simpletagdisplay.gateway.trend.TrendListStore;
import com.inductiveautomation.ignition.common.model.values.BasicQualifiedValue;
import com.inductiveautomation.ignition.common.model.values.QualifiedValue;
import com.inductiveautomation.ignition.common.model.values.QualityCode;
import com.inductiveautomation.ignition.common.sqltags.model.types.DataType;
import com.inductiveautomation.ignition.common.tags.config.types.TagObjectType;
import com.inductiveautomation.ignition.common.tags.model.SecurityContext;
import com.inductiveautomation.ignition.common.tags.model.TagPath;
import com.inductiveautomation.perspective.gateway.api.SessionScope;
import org.junit.jupiter.api.Test;

/** {@code system.ctg} trend list calls: the "Trend Tag" checks with the session's user, results, list bounds. */
class TrendScriptOpsTest {

    private static final UserContext OPERATOR = UserContext.of(true, "operator", List.of("Operator"), Set.of(),
        SessionScope.Client, true);

    private final TrendListStore store = new TrendListStore(() -> 3, () -> 2);
    private final TrendScriptOps.Env env = new TrendScriptOps.Env(store,
        FloorPolicy.from(ModuleSettings.Settings.read(Map.<String, String>of()::get, w -> { }), w -> { }), 3, 2000);

    /** A session whose tags answer from {@code tags} (full path, lower case → reply); unknown tags are Bad_NotFound. */
    private static final class FakeSession implements TrendScriptOps.Target {
        final UUID id = UUID.randomUUID();
        final Map<String, Map<String, QualifiedValue>> tags = new HashMap<>();
        final AtomicInteger reads = new AtomicInteger();
        final List<SecurityContext> contexts = new ArrayList<>();
        boolean hang;

        @Override
        public UUID sessionId() {
            return id;
        }

        @Override
        public UserContext user() {
            return OPERATOR;
        }

        @Override
        public String defaultProvider() {
            return "CMS";
        }

        @Override
        public CompletableFuture<Map<String, QualifiedValue>> read(Map<String, TagPath> paths, SecurityContext ctx) {
            reads.incrementAndGet();
            contexts.add(ctx);
            if (hang) {
                return new CompletableFuture<>();
            }
            TagPath value = paths.get(TagMetaReader.VALUE);
            String key = value.toStringFull().toLowerCase();
            Map<String, QualifiedValue> reply = tags.get(key);
            if (reply == null) {
                reply = Map.of(TagMetaReader.VALUE, new BasicQualifiedValue(null, QualityCode.Bad_NotFound, new Date()));
            }
            return CompletableFuture.completedFuture(reply);
        }

        @Override
        public HistoryAvailability.Status history(TagMetaReader.Meta meta) {
            return new HistoryAvailability().check(meta, () -> List.of("Core"));
        }

        void tag(String fullPath, QualityCode q, DataType dt, boolean history) {
            Map<String, QualifiedValue> m = new HashMap<>();
            m.put(TagMetaReader.VALUE, new BasicQualifiedValue(q.isGood() ? 21.5 : null, q, new Date()));
            m.put(TagMetaReader.TAG_TYPE, good(TagObjectType.AtomicTag));
            m.put(TagMetaReader.DATA_TYPE, good(dt));
            m.put(TagMetaReader.HISTORY_ENABLED, good(history));
            m.put(TagMetaReader.HISTORY_PROVIDER, good("Core"));
            tags.put(fullPath.toLowerCase(), m);
        }
    }

    private static QualifiedValue good(Object v) {
        return new BasicQualifiedValue(v, QualityCode.Good, new Date());
    }

    @Test
    void addsAHistorizedTagWithTheProjectProviderAndTheSessionUser() {
        FakeSession s = new FakeSession();
        s.tag("[CMS]GA1/GA1_101/TEMP/Sts_PV", QualityCode.Good, DataType.Float4, true);
        TrendScriptOps.Result r = TrendScriptOps.add(env, s, "GA1/GA1_101/TEMP/Sts_PV", null);
        assertTrue(r.ok());
        assertEquals(TrendScriptOps.ADDED, r.code());
        assertEquals("[CMS]GA1/GA1_101/TEMP/Sts_PV", r.tagPath(), "provider from the project default");
        assertEquals("default", r.group(), "blank group = default, like the Display Template");
        assertEquals(1, r.count());
        assertEquals(List.of("[CMS]GA1/GA1_101/TEMP/Sts_PV"), TrendScriptOps.list(env, s.id, ""));
        assertEquals("operator", store.get(s.id, "default").get(0).addedBy());
        assertEquals(OPERATOR.securityContext(), s.contexts.get(0), "read with the session user's context");

        TrendScriptOps.Result again = TrendScriptOps.add(env, s, "[cms]ga1/ga1_101/temp/sts_pv", "default");
        assertTrue(again.ok());
        assertEquals(TrendScriptOps.ALREADY, again.code(), "any spelling of the same tag");
        assertEquals(1, again.count());
    }

    @Test
    void refusesWhatTrendTagRefuses() {
        FakeSession s = new FakeSession();
        s.tag("[CMS]A/NoHistory", QualityCode.Good, DataType.Float4, false);
        s.tag("[CMS]A/Text", QualityCode.Good, DataType.String, true);
        s.tag("[CMS]A/Secret", QualityCode.Bad_AccessDenied, DataType.Float4, true);
        assertEquals("NO_HISTORY", TrendScriptOps.add(env, s, "A/NoHistory", null).code());
        assertEquals("UNSUPPORTED_TYPE", TrendScriptOps.add(env, s, "A/Text", null).code());
        assertEquals("ACCESS_DENIED", TrendScriptOps.add(env, s, "A/Secret", null).code());
        assertEquals("TAG_NOT_FOUND", TrendScriptOps.add(env, s, "A/Missing", null).code());
        TrendScriptOps.Result denied = TrendScriptOps.add(env, s, "[System]Gateway/CurrentDateTime", null);
        assertEquals("OUT_OF_SCOPE", denied.code(), "ctg.read.deniedProviders (System by default)");
        assertEquals(4, s.reads.get(), "a denied provider is refused before any read");
        TrendScriptOps.Result bad = TrendScriptOps.add(env, s, "", null);
        assertFalse(bad.ok());
        assertEquals("NO_TAG_PATH", bad.code(), "the path parser's code; the script layer raises before this");
        assertTrue(store.get(s.id, "default").isEmpty());
    }

    @Test
    void listBoundsAndGroups() {
        FakeSession s = new FakeSession();
        for (int i = 1; i <= 4; i++) {
            s.tag("[CMS]P/T" + i, QualityCode.Good, DataType.Float8, true);
        }
        for (int i = 1; i <= 3; i++) {
            assertTrue(TrendScriptOps.add(env, s, "P/T" + i, null).ok());
        }
        TrendScriptOps.Result full = TrendScriptOps.add(env, s, "P/T4", null);
        assertEquals("TREND_LIST_FULL", full.code());
        assertEquals(3, full.count());
        assertEquals(TrendScriptOps.ADDED, TrendScriptOps.add(env, s, "P/T4", "floor plan").code());
        assertEquals(List.of("[CMS]P/T4"), TrendScriptOps.list(env, s.id, "floor_plan"), "group names are normalized");
        s.tag("[CMS]P/T5", QualityCode.Good, DataType.Float8, true);
        assertEquals("TREND_LIST_FULL", TrendScriptOps.add(env, s, "P/T5", "third").code(), "groups per session");
    }

    @Test
    void removeAndClear() {
        FakeSession s = new FakeSession();
        s.tag("[CMS]R/A", QualityCode.Good, DataType.Float8, true);
        s.tag("[CMS]R/B", QualityCode.Good, DataType.Boolean, true);
        TrendScriptOps.add(env, s, "R/A", null);
        TrendScriptOps.add(env, s, "R/B", null);
        TrendScriptOps.Result r = TrendScriptOps.remove(env, s, "[cms]r/a", null);
        assertTrue(r.ok());
        assertEquals(TrendScriptOps.REMOVED, r.code());
        assertEquals(1, r.count());
        assertEquals(TrendScriptOps.NOT_IN_LIST, TrendScriptOps.remove(env, s, "R/A", null).code());
        TrendScriptOps.Result c = TrendScriptOps.clear(env, s, null);
        assertTrue(c.ok());
        assertEquals(1, c.toMap(false, true).get("removed"));
        assertEquals(0, c.count());
        assertEquals(TrendScriptOps.CLEARED, TrendScriptOps.clear(env, s, null).code(), "clearing an empty list is fine");
    }

    @Test
    void aSlowReadTimesOutWithoutAdding() {
        TrendScriptOps.Env quick = new TrendScriptOps.Env(store, env.floor, 3, 50);
        FakeSession s = new FakeSession();
        s.hang = true;
        TrendScriptOps.Result r = TrendScriptOps.add(quick, s, "X/Y", null);
        assertEquals("TIMEOUT", r.code());
        assertTrue(store.get(s.id, "default").isEmpty());
    }

    @Test
    void notFoundAnswersWithoutASession() {
        TrendScriptOps.Result r = TrendScriptOps.notFound(TrendScriptOps.SESSION_NOT_FOUND, "A/B", null, 32);
        assertFalse(r.ok());
        Map<String, Object> m = r.toMap(true, false);
        assertEquals("SESSION_NOT_FOUND", m.get("result"));
        assertEquals("default", m.get("group"));
        assertEquals(-1, m.get("count"));
        assertEquals(List.of("ok", "result", "message", "tagPath", "group", "count", "max"), List.copyOf(m.keySet()));
    }
}
