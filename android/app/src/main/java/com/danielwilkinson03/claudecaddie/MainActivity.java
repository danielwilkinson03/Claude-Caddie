package com.danielwilkinson03.claudecaddie;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DocStorePlugin.class);
        registerPlugin(RoundScreenPlugin.class);
        registerPlugin(CompassPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
