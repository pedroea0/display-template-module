package com.example.simpletagdisplay.gateway.script;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import com.example.simpletagdisplay.gateway.GatewayServices;
import com.example.simpletagdisplay.gateway.ModuleSettings;
import com.example.simpletagdisplay.gateway.ops.TrendScriptOps;
import com.example.simpletagdisplay.gateway.perspective.PerspectiveInternals;
import com.example.simpletagdisplay.gateway.security.UserContext;
import com.example.simpletagdisplay.gateway.tags.HistoryAvailability;
import com.example.simpletagdisplay.gateway.tags.TagMetaReader;
import com.inductiveautomation.ignition.common.model.values.QualifiedValue;
import com.inductiveautomation.ignition.common.script.builtin.KeywordArgs;
import com.inductiveautomation.ignition.common.script.builtin.PyArgumentMap;
import com.inductiveautomation.ignition.common.script.hints.JythonElement;
import com.inductiveautomation.ignition.common.tags.model.SecurityContext;
import com.inductiveautomation.ignition.common.tags.model.TagPath;
import com.inductiveautomation.perspective.gateway.session.InternalSession;
import org.python.core.Py;
import org.python.core.PyDictionary;
import org.python.core.PyList;
import org.python.core.PyObject;

/**
 * {@code system.ctg}: the session trend list for scripts in gateway scope (Perspective scripts, WebDev, gateway and
 * tag event scripts). Registered by the gateway hook for every project script manager.
 *
 * <ul>
 *   <li>{@code trendAdd(tagPath, trendGroup="default", sessionId=None)}</li>
 *   <li>{@code trendRemove(tagPath, trendGroup="default", sessionId=None)}</li>
 *   <li>{@code trendClear(trendGroup="default", sessionId=None)}</li>
 *   <li>{@code getTrendList(trendGroup="default", sessionId=None)}</li>
 * </ul>
 *
 * Without {@code sessionId} the call uses the Perspective session whose script is running, like
 * {@code system.perspective.*}; outside a Perspective script it raises {@code ValueError}. A malformed id raises
 * {@code ValueError} too. Everything else (no such session, module stopping, a refused tag) comes back as a
 * dictionary with {@code ok} False and a {@code result} code; see {@link TrendScriptOps}.
 *
 * <p>The services are looked up per call: script managers are initialized before the module starts and outlive a
 * module restart.
 */
public final class CtgScriptModule {

    // Package-private: public members of this class show up in dir(system.ctg). Registration is in CtgScripting.

    /** Resource bundle prefix of the function docs ({@code CtgScript.properties} next to this class). */
    static final String BUNDLE = "CtgScript";

    /** Script module path. */
    static final String PATH = "system.ctg";

    @JythonElement(docBundlePrefix = BUNDLE)
    @KeywordArgs(names = {"tagPath", "trendGroup", "sessionId"}, types = {String.class, String.class, String.class})
    public PyDictionary trendAdd(PyObject[] pyArgs, String[] keywords) {
        PyArgumentMap a = PyArgumentMap.interpretPyArgs(pyArgs, keywords, CtgScriptModule.class, "trendAdd");
        String path = requiredPath(a, "trendAdd");
        String group = a.getStringArg("trendGroup", null);
        Call c = resolve(a, path, group);
        TrendScriptOps.Result r = c.failure != null ? c.failure : TrendScriptOps.add(c.env, c.target, path, group);
        return dict(r.toMap(true, false));
    }

    @JythonElement(docBundlePrefix = BUNDLE)
    @KeywordArgs(names = {"tagPath", "trendGroup", "sessionId"}, types = {String.class, String.class, String.class})
    public PyDictionary trendRemove(PyObject[] pyArgs, String[] keywords) {
        PyArgumentMap a = PyArgumentMap.interpretPyArgs(pyArgs, keywords, CtgScriptModule.class, "trendRemove");
        String path = requiredPath(a, "trendRemove");
        String group = a.getStringArg("trendGroup", null);
        Call c = resolve(a, path, group);
        TrendScriptOps.Result r = c.failure != null ? c.failure : TrendScriptOps.remove(c.env, c.target, path, group);
        return dict(r.toMap(true, false));
    }

    @JythonElement(docBundlePrefix = BUNDLE)
    @KeywordArgs(names = {"trendGroup", "sessionId"}, types = {String.class, String.class})
    public PyDictionary trendClear(PyObject[] pyArgs, String[] keywords) {
        PyArgumentMap a = PyArgumentMap.interpretPyArgs(pyArgs, keywords, CtgScriptModule.class, "trendClear");
        String group = a.getStringArg("trendGroup", null);
        Call c = resolve(a, null, group);
        TrendScriptOps.Result r = c.failure != null ? c.failure : TrendScriptOps.clear(c.env, c.target, group);
        return dict(r.toMap(false, true));
    }

    @JythonElement(docBundlePrefix = BUNDLE)
    @KeywordArgs(names = {"trendGroup", "sessionId"}, types = {String.class, String.class})
    public PyList getTrendList(PyObject[] pyArgs, String[] keywords) {
        PyArgumentMap a = PyArgumentMap.interpretPyArgs(pyArgs, keywords, CtgScriptModule.class, "getTrendList");
        String group = a.getStringArg("trendGroup", null);
        Call c = resolve(a, null, group);
        PyList out = new PyList();
        if (c.failure == null) {
            for (String p : TrendScriptOps.list(c.env, c.target.sessionId(), group)) {
                out.append(Py.newUnicode(p));
            }
        }
        return out;
    }

    // =========================================================================================================
    // Session resolution
    // =========================================================================================================

    /** A resolved call: either env + target, or the failure to answer with. */
    private static final class Call {
        TrendScriptOps.Env env;
        TrendScriptOps.Target target;
        TrendScriptOps.Result failure;
    }

    private static String requiredPath(PyArgumentMap a, String function) {
        Object raw = a.getArg("tagPath", null);
        if (raw == null || raw.toString().trim().isEmpty()) {
            throw Py.ValueError(PATH + "." + function + ": tagPath is required");
        }
        return raw.toString();
    }

    private static Call resolve(PyArgumentMap a, String path, String group) {
        Call c = new Call();
        GatewayServices s = GatewayServices.current();
        if (s == null || s.isClosed()) {
            c.failure = TrendScriptOps.notFound(TrendScriptOps.MODULE_STOPPING, path, group, 0);
            return c;
        }
        ModuleSettings.Settings settings = s.settings().get();
        c.env = new TrendScriptOps.Env(s.trendStore(), s.floorPolicy(), settings.trendMaxPens(), settings.readTimeoutMs());
        Object rawId = a.getArg("sessionId", null);
        String id = rawId == null ? "" : rawId.toString().trim();
        Optional<InternalSession> session;
        if (id.isEmpty()) {
            session = PerspectiveInternals.currentSession();
            if (session.isEmpty()) {
                throw Py.ValueError(PATH + ": sessionId is required outside a Perspective session script");
            }
        } else {
            UUID uuid;
            try {
                uuid = UUID.fromString(id);
            } catch (IllegalArgumentException e) {
                throw Py.ValueError(PATH + ": sessionId is not a session id");
            }
            session = PerspectiveInternals.findSession(s.perspectiveContext(), uuid);
        }
        if (session.isEmpty()) {
            c.failure = TrendScriptOps.notFound(TrendScriptOps.SESSION_NOT_FOUND, path, group, settings.trendMaxPens());
            return c;
        }
        c.target = new SessionTarget(s, session.get());
        return c;
    }

    /** A live Perspective session as a {@link TrendScriptOps.Target}; the user is read once per call. */
    private static final class SessionTarget implements TrendScriptOps.Target {
        private final GatewayServices services;
        private final InternalSession session;
        private final UserContext user;

        SessionTarget(GatewayServices services, InternalSession session) {
            this.services = services;
            this.session = session;
            this.user = UserContext.of(session, 0);
        }

        @Override
        public UUID sessionId() {
            return session.getSessionId();
        }

        @Override
        public UserContext user() {
            return user;
        }

        @Override
        public String defaultProvider() {
            return PerspectiveInternals.projectDefaultTagProvider(services.gatewayContext(), session.getProjectName());
        }

        @Override
        public CompletableFuture<Map<String, QualifiedValue>> read(Map<String, TagPath> paths, SecurityContext ctx) {
            return TagMetaReader.read(session.getTagManager(), paths, ctx);
        }

        @Override
        public HistoryAvailability.Status history(TagMetaReader.Meta meta) {
            return services.shared(HistoryAvailability.class, HistoryAvailability::new)
                .check(meta, () -> session.getTagHistoryManager().getTagHistoryProviders());
        }
    }

    private static PyDictionary dict(Map<String, Object> m) {
        PyDictionary d = new PyDictionary();
        for (Map.Entry<String, Object> e : m.entrySet()) {
            d.__setitem__(Py.newUnicode(e.getKey()), Py.java2py(e.getValue()));
        }
        return d;
    }

    /** The functions, for the docs test. */
    static List<String> functions() {
        return List.of("trendAdd", "trendRemove", "trendClear", "getTrendList");
    }
}
