package com.allday.biblestudy;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkInstallerPlugin.class);
        registerPlugin(OfflineStorePlugin.class);
        registerPlugin(AudioControlPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
