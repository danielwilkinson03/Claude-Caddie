package com.danielwilkinson03.claudecaddie;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class CompassPluginTest {

    /** The phone's rotation when he faces `heading` with the top edge raised by `tilt` degrees, as Android reports it. */
    private static float[] held(double heading, double tilt) {
        double h = Math.toRadians(heading);
        double t = Math.toRadians(tilt);
        return new float[] {
            (float) Math.cos(h), (float) (Math.sin(h) * Math.cos(t)), (float) (-Math.sin(h) * Math.sin(t)),
            (float) -Math.sin(h), (float) (Math.cos(h) * Math.cos(t)), (float) (-Math.cos(h) * Math.sin(t)),
            0, (float) Math.sin(t), (float) Math.cos(t),
        };
    }

    @Test
    public void readsTheSameHeadingHoweverThePhoneIsHeld() {
        for (int heading = 0; heading < 360; heading += 45)
            for (int tilt : new int[] { 0, 30, 60, 90, 110 })
                assertEquals(heading, (CompassPlugin.headingOf(held(heading, tilt), 0) + 0.01) % 360, 0.05);
    }

    @Test
    public void correctsForMagneticNorth() {
        assertEquals(80, CompassPlugin.headingOf(held(90, 30), -10), 0.05);
        assertEquals(355, CompassPlugin.headingOf(held(5, 30), -10), 0.05);
    }
}
