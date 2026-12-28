package com.danielwilkinson03.claudecaddie;

import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** During a round: no unlocking to see the hole, and the screen doesn't switch off while he is choosing a club. */
@CapacitorPlugin(name = "RoundScreen")
public class RoundScreenPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        boolean overLock = call.getBoolean("overLock", false);
        boolean stayOn = call.getBoolean("stayOn", false);
        getActivity().runOnUiThread(() -> {
            getActivity().setShowWhenLocked(overLock);
            if (stayOn) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }
}
