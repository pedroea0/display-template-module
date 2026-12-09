package com.example.simpletagdisplay.gateway.ops;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import com.example.simpletagdisplay.common.protocol.ErrorCode;
import com.example.simpletagdisplay.gateway.security.FloorPolicy;
import com.example.simpletagdisplay.gateway.security.UserContext;
import com.example.simpletagdisplay.gateway.tags.HistoryAvailability;
import com.example.simpletagdisplay.gateway.tags.TagMetaReader;
import com.example.simpletagdisplay.gateway.tags.TagPaths;
import com.example.simpletagdisplay.gateway.trend.TrendListStore;
import com.example.simpletagdisplay.gateway.util.Json;
import com.inductiveautomation.ignition.common.model.values.QualifiedValue;
import com.inductiveautomation.ignition.common.tags.model.SecurityContext;
import com.inductiveautomation.ignition.common.tags.model.TagPath;
import com.inductiveautomation.ignition.common.util.LoggerEx;

/**
 * The session trend list for scripts ({@code system.ctg.trendAdd}, {@code trendRemove}, {@code trendClear},
 * {@code getTrendList}), independent of Jython so JUnit can drive it.
 *
 * <h2>Same rules as "Trend Tag"</h2>
 * A script add passes the checks a chart's own {@code chart.trendAdd} applies to one path, with the <b>session's</b>
 * user, not the gateway's: path rules ({@code INVALID_PATH}, {@code PROVIDER_UNRESOLVED}), {@code
 * ctg.read.deniedProviders} ({@code OUT_OF_SCOPE}), one fresh read with the session user's security context
 * ({@code TAG_NOT_FOUND}, {@code ACCESS_DENIED}), trendable type and history ({@code UNSUPPORTED_TYPE},
 * {@code NO_HISTORY}), and the list bounds ({@code TREND_LIST_FULL}). A tag the session user may not read can therefore
 * not be put on that user's chart by a script either.
 *
 * <p>What a script cannot know is which chart will show the list: a chart's own scope and {@code trendEdit} settings
 * still apply when it renders the pens (a pen outside its scope shows <i>not allowed on this chart</i>).
 *
 * <h2>Results</h2>
 * Every call answers with a {@link Result}; runtime conditions never throw. Codes: {@code ADDED}, {@code ALREADY},
 * {@code REMOVED}, {@code NOT_IN_LIST}, {@code CLEARED} (ok), {@code SESSION_NOT_FOUND}, {@code MODULE_STOPPING}, or
 * the {@link ErrorCode} name of the failed check (not ok).
 */
public final class TrendScriptOps {

    private static final LoggerEx TREND = LoggerEx.newBuilder().build("SimpleTagDisplay.Trend");

    /** Meta keys of the fresh read, the same as {@code chart.trendAdd}. */
    static final List<String> READ_KEYS = List.of(TagMetaReader.VALUE, TagMetaReader.TAG_TYPE,
        TagMetaReader.DATA_TYPE, TagMetaReader.HISTORY_ENABLED, TagMetaReader.HISTORY_PROVIDER);

    public static final String ADDED = "ADDED";
    public static final String ALREADY = "ALREADY";
    public static final String REMOVED = "REMOVED";
    public static final String NOT_IN_LIST = "NOT_IN_LIST";
    public static final String CLEARED = "CLEARED";
    public static final String SESSION_NOT_FOUND = "SESSION_NOT_FOUND";
    public static final String MODULE_STOPPING = ErrorCode.MODULE_STOPPING.name();

    private TrendScriptOps() {
    }

    /** One Perspective session as a script call sees it. */
    public interface Target {
        UUID sessionId();

        /** The session's user right now (tag Read Permissions apply to the fresh read). */
        UserContext user();

        /** The project's default tag provider, for paths without {@code [provider]}. */
        String defaultProvider();

        /** One batched tag read (key → path) with {@code ctx}. */
        CompletableFuture<Map<String, QualifiedValue>> read(Map<String, TagPath> paths, SecurityContext ctx);

        HistoryAvailability.Status history(TagMetaReader.Meta meta);
    }

    /** What the module provides to every call. */
    public static final class Env {
        final TrendListStore store;
        final FloorPolicy floor;
        final int maxPens;
        final long readTimeoutMs;

        public Env(TrendListStore store, FloorPolicy floor, int maxPens, long readTimeoutMs) {
            this.store = store;
            this.floor = floor;
            this.maxPens = maxPens;
            this.readTimeoutMs = readTimeoutMs;
        }
    }

    /** Outcome of one call. Immutable. */
    public static final class Result {
        private final boolean ok;
        private final String code;
        private final String message;
        private final String tagPath;
        private final String group;
        private final int count;
        private final int max;
        private final int removed;

        Result(boolean ok, String code, String message, String tagPath, String group, int count, int max, int removed) {
            this.ok = ok;
            this.code = code;
            this.message = message;
            this.tagPath = tagPath;
            this.group = group;
            this.count = count;
            this.max = max;
            this.removed = removed;
        }

        public boolean ok() {
            return ok;
        }

        public String code() {
            return code;
        }

        public String message() {
            return message;
        }

        public String tagPath() {
            return tagPath;
        }

        public String group() {
            return group;
        }

        public int count() {
            return count;
        }

        /**
         * The script's dictionary: {@code ok, result, message, group, count, max}, plus {@code tagPath} (add/remove)
         * or {@code removed} (clear). {@code count} is the list size after the call, -1 when unknown.
         */
        public Map<String, Object> toMap(boolean withPath, boolean withRemoved) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ok", ok);
            m.put("result", code);
            m.put("message", message);
            if (withPath) {
                m.put("tagPath", tagPath);
            }
            m.put("group", group);
            m.put("count", count);
            m.put("max", max);
            if (withRemoved) {
                m.put("removed", removed);
            }
            return Collections.unmodifiableMap(m);
        }
    }

    /** Trend group of a script call: blank or null is {@code "default"}, like the Display Template's. */
    public static String group(String raw) {
        return TagPaths.normTrendGroup(raw, false);
    }

    /** A failure before any session was found (no session, module stopped). */
    public static Result notFound(String code, String rawPath, String rawGroup, int max) {
        String message = SESSION_NOT_FOUND.equals(code)
            ? "No running Perspective session has this id."
            : ErrorCode.MODULE_STOPPING.defaultMessage();
        return new Result(false, code, message, rawPath, group(rawGroup), -1, max, 0);
    }

    // =========================================================================================================
    // Calls
    // =========================================================================================================

    /** {@code trendAdd}: the "Trend Tag" checks for one path, then the add. Blocks for at most the read timeout. */
    public static Result add(Env env, Target t, String rawPath, String rawGroup) {
        String group = group(rawGroup);
        TagPaths.Parsed parsed = TagPaths.parse(rawPath, t.defaultProvider());
        if (!parsed.ok()) {
            return fail(env, t, parsed.error(), rawPath, group);
        }
        TagPath path = parsed.path();
        String full = path.toStringFull();
        if (env.floor.readProviderDenied(path.getSource())) {
            return fail(env, t, ErrorCode.OUT_OF_SCOPE, full, group);
        }
        UserContext user = t.user();
        Map<String, QualifiedValue> read;
        try {
            read = t.read(ChartOps.metaReads("", path, READ_KEYS), user.securityContext())
                .get(env.readTimeoutMs, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            return fail(env, t, ErrorCode.TIMEOUT, full, group);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return fail(env, t, ErrorCode.INTERNAL, full, group);
        } catch (ExecutionException | RuntimeException e) {
            TREND.warn("Tag read for system.ctg.trendAdd failed: " + Json.sanitizeForLog(full), e);
            return fail(env, t, ErrorCode.INTERNAL, full, group);
        }
        ErrorCode facts = ChartOps.trendAddFacts(read == null ? Map.of() : read, t::history);
        if (facts != null) {
            return fail(env, t, facts, full, group);
        }
        TrendListStore.AddResult r = env.store.add(t.sessionId(), group, full, user.userName());
        if (r == TrendListStore.AddResult.FULL || r == TrendListStore.AddResult.GROUPS_FULL) {
            return fail(env, t, ErrorCode.TREND_LIST_FULL, full, group);
        }
        boolean added = r == TrendListStore.AddResult.ADDED;
        if (added) {
            TREND.debugf("script trend add session=%s group=%s user=%s tag=%s", t.sessionId(), group,
                Json.sanitizeForLog(user.userName()), Json.sanitizeForLog(full));
        }
        return ok(env, t, added ? ADDED : ALREADY,
            added ? "Added to the trend list." : "Already on the trend list.", full, group, 0);
    }

    /** {@code trendRemove}: path rules only (no read), like "Stop trending". */
    public static Result remove(Env env, Target t, String rawPath, String rawGroup) {
        String group = group(rawGroup);
        TagPaths.Parsed parsed = TagPaths.parse(rawPath, t.defaultProvider());
        if (!parsed.ok()) {
            return fail(env, t, parsed.error(), rawPath, group);
        }
        String full = parsed.path().toStringFull();
        boolean removed = env.store.remove(t.sessionId(), group, full);
        return ok(env, t, removed ? REMOVED : NOT_IN_LIST,
            removed ? "Removed from the trend list." : "Not on the trend list.", full, group, removed ? 1 : 0);
    }

    /** {@code trendClear}: empties one group of the session. */
    public static Result clear(Env env, Target t, String rawGroup) {
        String group = group(rawGroup);
        int before = env.store.get(t.sessionId(), group).size();
        env.store.clear(t.sessionId(), group);
        return ok(env, t, CLEARED, "The trend list is empty.", null, group, before);
    }

    /** {@code getTrendList}: the canonical paths of one group, in the order they were added. */
    public static List<String> list(Env env, UUID sessionId, String rawGroup) {
        List<String> out = new ArrayList<>();
        for (TrendListStore.Entry e : env.store.get(sessionId, group(rawGroup))) {
            out.add(e.path());
        }
        return out;
    }

    private static Result ok(Env env, Target t, String code, String message, String path, String group, int removed) {
        return new Result(true, code, message, path, group, env.store.get(t.sessionId(), group).size(), env.maxPens,
            removed);
    }

    private static Result fail(Env env, Target t, ErrorCode code, String path, String group) {
        return new Result(false, code.name(), code.defaultMessage(), path, group,
            env.store.get(t.sessionId(), group).size(), env.maxPens, 0);
    }
}
