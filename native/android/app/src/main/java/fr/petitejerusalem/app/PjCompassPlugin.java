package fr.petitejerusalem.app;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * L'étalonnage du magnétomètre, pour la boussole du Kotel.
 *
 * La webview donne le cap à la page (deviceorientationabsolute), jamais sa
 * précision. Le système, lui, la connaît : chaque mesure du champ magnétique
 * porte son statut d'étalonnage (SENSOR_STATUS_ACCURACY_HIGH, MEDIUM, LOW,
 * UNRELIABLE), celui-là même qui fait dire à Google Maps qu'il faut calibrer.
 * Ce plugin l'écoute pendant que la boussole est ouverte et le remonte à la
 * page (src/services/nativeCompassAccuracy.ts) ; le cap, lui, reste calculé
 * par la webview.
 *
 * It also gives « Trouver la lune » the raw magnetometer (startMagnet), the
 * phone's own magnets included, with how the phone was held from the
 * gyroscope alone, and the Earth's field at the reader's place: the page
 * calibrates the compass itself (src/services/compassFit.ts), since Android
 * can call one calibrated while it is far off.
 *
 * Fichier versionné dans native/android/, copié dans android/ (git-ignoré)
 * par scripts/setup-android.mjs et enregistré dans MainActivity.
 */
@CapacitorPlugin(name = "PjCompass")
public class PjCompassPlugin extends Plugin implements SensorEventListener {

    /** Aucun statut encore remonté : le premier, quel qu'il soit, part. */
    private static final int NONE = Integer.MIN_VALUE;

    private SensorManager manager;
    private Sensor sensor;
    /** La page a demandé l'écoute (elle reprend au retour de l'app). */
    private boolean wanted = false;
    private boolean listening = false;
    private int accuracy = NONE;

    /** Twenty readings a second are plenty for a hand that turns. */
    private static final long MAGNET_PERIOD_NS = 50_000_000L;

    private boolean magnetWanted = false;
    private boolean magnetListening = false;
    /** The last attitude from the gyroscope and gravity: x, y, z, w. */
    private float[] held;
    private long magnetSentAt = 0;
    private final SensorEventListener magnetListener =
        new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (event.sensor.getType() == Sensor.TYPE_GAME_ROTATION_VECTOR) {
                    // Android gives w first here.
                    float[] q = new float[4];
                    SensorManager.getQuaternionFromVector(q, event.values);
                    held = new float[] { q[1], q[2], q[3], q[0] };
                } else if (held != null && event.timestamp - magnetSentAt >= MAGNET_PERIOD_NS) {
                    magnetSentAt = event.timestamp;
                    JSObject data = new JSObject();
                    data.put("attitude", numbers(held, 0, 4));
                    data.put("field", numbers(event.values, 0, 3));
                    data.put("bias", numbers(event.values, 3, 6));
                    notifyListeners("magnet", data);
                }
            }

            @Override
            public void onAccuracyChanged(Sensor changed, int value) {}
        };

    private static JSArray numbers(float[] values, int from, int to) {
        JSArray array = new JSArray();
        for (int i = from; i < to; i++) array.put((Object) Double.valueOf(values[i]));
        return array;
    }

    @PluginMethod
    public void startMagnet(PluginCall call) {
        magnetWanted = true;
        listenMagnet();
        GeomagneticField model = new GeomagneticField(
            call.getDouble("latitude", 0.0).floatValue(),
            call.getDouble("longitude", 0.0).floatValue(),
            0,
            System.currentTimeMillis()
        );
        // Nanoteslas in the model, Z toward the ground; microteslas from the sensor.
        JSObject earth = new JSObject();
        earth.put("horizontal", model.getHorizontalStrength() / 1000.0);
        earth.put("down", model.getZ() / 1000.0);
        earth.put("declination", (double) model.getDeclination());
        call.resolve(earth);
    }

    @PluginMethod
    public void stopMagnet(PluginCall call) {
        magnetWanted = false;
        releaseMagnet();
        call.resolve();
    }

    private void listenMagnet() {
        if (magnetListening) return;
        SensorManager sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensors == null) return;
        Sensor raw = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED);
        Sensor turning = sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
        if (raw == null || turning == null) return;
        manager = sensors;
        held = null;
        magnetListening =
            sensors.registerListener(magnetListener, turning, SensorManager.SENSOR_DELAY_GAME) &&
            sensors.registerListener(magnetListener, raw, SensorManager.SENSOR_DELAY_GAME);
        if (!magnetListening) sensors.unregisterListener(magnetListener);
    }

    private void releaseMagnet() {
        if (!magnetListening) return;
        manager.unregisterListener(magnetListener);
        magnetListening = false;
    }

    @PluginMethod
    public void start(PluginCall call) {
        wanted = true;
        accuracy = NONE;
        listen();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        release();
        call.resolve();
    }

    /**
     * Branche le magnétomètre. Un appareil qui n'en a pas ne remonte rien : la
     * précision reste inconnue côté page.
     */
    private void listen() {
        if (listening) return;
        if (manager == null) {
            manager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        }
        if (manager == null) return;
        if (sensor == null) sensor = manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        if (sensor == null) return;
        // Le rythme le plus lent suffit : on ne lit que le statut, qui
        // change en secondes, pas la mesure.
        listening = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL);
    }

    private void release() {
        if (!listening) return;
        manager.unregisterListener(this);
        listening = false;
    }

    // L'app en arrière-plan n'a pas à garder le capteur allumé.
    @Override
    protected void handleOnPause() {
        release();
        releaseMagnet();
    }

    @Override
    protected void handleOnResume() {
        if (wanted) listen();
        if (magnetWanted) listenMagnet();
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        magnetWanted = false;
        release();
        releaseMagnet();
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        report(event.accuracy);
    }

    @Override
    public void onAccuracyChanged(Sensor changed, int value) {
        report(value);
    }

    private void report(int value) {
        if (value == accuracy) return;
        accuracy = value;
        JSObject data = new JSObject();
        data.put("accuracy", value);
        notifyListeners("accuracy", data);
    }
}
