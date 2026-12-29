package com.danielwilkinson03.claudecaddie;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Which way the phone points, for turning an arrow toward the green. Runs only while that arrow is showing. */
@CapacitorPlugin(name = "Compass")
public class CompassPlugin extends Plugin implements SensorEventListener {

    /** The phone's own estimate of its error. Beyond this an arrow could point at the wrong hole. */
    private static final float UNSURE_RADIANS = (float) Math.toRadians(45);

    private SensorManager sensors;
    private Sensor compass;
    private float declination;
    private boolean wanted;
    private boolean unreliable;

    @Override
    public void load() {
        sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        compass = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lon = call.getDouble("lon");
        if (compass == null || lat == null || lon == null) {
            call.reject("No compass");
            return;
        }
        declination = new GeomagneticField(lat.floatValue(), lon.floatValue(), 0, System.currentTimeMillis()).getDeclination();
        wanted = true;
        unreliable = false;
        listen();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        sensors.unregisterListener(this);
        call.resolve();
    }

    private void listen() {
        sensors.unregisterListener(this);
        sensors.registerListener(this, compass, SensorManager.SENSOR_DELAY_UI);
    }

    @Override
    protected void handleOnPause() {
        sensors.unregisterListener(this);
    }

    @Override
    protected void handleOnResume() {
        if (wanted) listen();
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        sensors.unregisterListener(this);
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        float[] r = new float[9];
        SensorManager.getRotationMatrixFromVector(r, event.values);
        boolean wide = event.values.length > 4 && event.values[4] > UNSURE_RADIANS;
        JSObject heading = new JSObject();
        heading.put("deg", headingOf(r, declination));
        heading.put("unsure", unreliable || wide);
        notifyListeners("heading", heading);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        unreliable = accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE || accuracy == SensorManager.SENSOR_STATUS_ACCURACY_LOW;
    }

    /**
     * Degrees clockwise from true north. Adding the direction of the phone's top edge to the direction of its back
     * gives the way he faces whether he holds it flat, upright or anywhere between.
     */
    static double headingOf(float[] r, float declination) {
        double east = r[1] - r[2];
        double north = r[4] - r[5];
        return (Math.toDegrees(Math.atan2(east, north)) + declination + 720) % 360;
    }
}
