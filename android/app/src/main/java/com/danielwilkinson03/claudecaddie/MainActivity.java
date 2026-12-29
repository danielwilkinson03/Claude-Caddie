package com.danielwilkinson03.claudecaddie;

import android.os.Bundle;
import android.view.KeyEvent;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DocStorePlugin.class);
        registerPlugin(RoundScreenPlugin.class);
        registerPlugin(CompassPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        PluginHandle round = getBridge() == null ? null : getBridge().getPlugin("RoundScreen");
        if (round != null && ((RoundScreenPlugin) round.getInstance()).takeKey(event)) return true;
        return super.dispatchKeyEvent(event);
    }
}
