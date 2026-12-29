package com.danielwilkinson03.claudecaddie;

import android.media.AudioManager;
import android.view.KeyEvent;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** During a round: no unlocking to see the hole, and the screen doesn't switch off while he is choosing a club. */
@CapacitorPlugin(name = "RoundScreen")
public class RoundScreenPlugin extends Plugin {

    private final VolumePress press = new VolumePress();

    /** True when a volume button was used to mark a shot, so it must not change the volume too. */
    boolean takeKey(KeyEvent event) {
        if (!VolumePress.isVolume(event)) return false;
        AudioManager audio = getContext().getSystemService(AudioManager.class);
        boolean onCall = audio.getMode() != AudioManager.MODE_NORMAL;
        boolean wanted = hasListeners("volume") && !onCall;
        if (press.isQuick(event, wanted)) notifyListeners("volume", new JSObject());
        return wanted;
    }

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
