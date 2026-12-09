package com.example.simpletagdisplay.gateway.script;

import com.inductiveautomation.ignition.common.BundleUtil;
import com.inductiveautomation.ignition.common.script.ScriptManager;
import com.inductiveautomation.ignition.common.script.hints.PropertiesFileDocProvider;

/**
 * Registers {@code system.ctg} for the gateway hook. Kept apart from {@link CtgScriptModule} because every public
 * member of that class is visible to scripts.
 */
public final class CtgScripting {

    private CtgScripting() {
    }

    /** Hook {@code setup()}: the function docs ({@code CtgScript.properties}). */
    public static void addDocBundle() {
        BundleUtil.get().addBundle(CtgScriptModule.BUNDLE, CtgScriptModule.class, CtgScriptModule.BUNDLE);
    }

    /** Hook {@code initializeScriptManager()}: adds {@code system.ctg} to a gateway script manager. */
    public static void register(ScriptManager manager) {
        manager.addScriptModule(CtgScriptModule.PATH, new CtgScriptModule(), new PropertiesFileDocProvider());
    }
}
