package com.danielwilkinson03.claudecaddie;

import android.view.KeyEvent;

/** Tells a deliberate press of a volume button from a squeeze in a pocket or a screenshot. */
class VolumePress {

    /** Held longer than this, something is probably leaning on the button. */
    static final long LONGEST_MS = 1000;

    private int down = KeyEvent.KEYCODE_UNKNOWN;

    static boolean isVolume(KeyEvent event) {
        return event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP || event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN;
    }

    /** True once for each quick press, as the button is let go. `wanted` is whether presses mark a shot right now. */
    boolean isQuick(KeyEvent event, boolean wanted) {
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() == 0) down = wanted ? event.getKeyCode() : KeyEvent.KEYCODE_UNKNOWN;
            return false;
        }
        boolean quick = wanted && down == event.getKeyCode() && !event.isCanceled()
            && event.getEventTime() - event.getDownTime() <= LONGEST_MS;
        down = KeyEvent.KEYCODE_UNKNOWN;
        return quick;
    }
}
