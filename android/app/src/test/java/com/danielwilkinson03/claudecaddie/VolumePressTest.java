package com.danielwilkinson03.claudecaddie;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class VolumePressTest {

    private static final int UP = KeyEvent.KEYCODE_VOLUME_UP;
    private final VolumePress press = new VolumePress();

    private static KeyEvent key(int action, int code, long heldMs, int repeat) {
        return new KeyEvent(5000, 5000 + heldMs, action, code, repeat);
    }

    private boolean pressFor(int code, long heldMs) {
        assertFalse(press.isQuick(key(KeyEvent.ACTION_DOWN, code, 0, 0), true));
        for (int i = 1; i * 50L < heldMs; i++) assertFalse(press.isQuick(key(KeyEvent.ACTION_DOWN, code, i * 50L, i), true));
        return press.isQuick(key(KeyEvent.ACTION_UP, code, heldMs, 0), true);
    }

    @Test
    public void eitherButtonCountsOncePerPress() {
        assertTrue(pressFor(UP, 120));
        assertTrue(pressFor(KeyEvent.KEYCODE_VOLUME_DOWN, 700));
        assertFalse(press.isQuick(key(KeyEvent.ACTION_UP, UP, 900, 0), true));
    }

    @Test
    public void ignoresAButtonHeldInAPocket() {
        assertFalse(pressFor(UP, 1500));
    }

    @Test
    public void ignoresAPressThePhoneTookForAScreenshot() {
        press.isQuick(key(KeyEvent.ACTION_DOWN, UP, 0, 0), true);
        assertFalse(press.isQuick(KeyEvent.changeFlags(key(KeyEvent.ACTION_UP, UP, 100, 0), KeyEvent.FLAG_CANCELED), true));
    }

    @Test
    public void ignoresAPressThatBeganBeforeItWasWanted() {
        press.isQuick(key(KeyEvent.ACTION_DOWN, UP, 0, 0), false);
        assertFalse(press.isQuick(key(KeyEvent.ACTION_UP, UP, 100, 0), true));
    }

    @Test
    public void onlyVolumeButtons() {
        assertTrue(VolumePress.isVolume(key(KeyEvent.ACTION_DOWN, UP, 0, 0)));
        assertFalse(VolumePress.isVolume(key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, 0, 0)));
    }
}
