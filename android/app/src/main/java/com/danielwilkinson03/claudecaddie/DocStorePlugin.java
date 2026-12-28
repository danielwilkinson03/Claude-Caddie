package com.danielwilkinson03.claudecaddie;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "DocStore")
public class DocStorePlugin extends Plugin {

    private DocDatabase database;

    @Override
    public void load() {
        database = new DocDatabase(getContext());
    }

    @PluginMethod
    public void loadAll(PluginCall call) {
        try {
            JSArray docs = new JSArray();
            for (DocDatabase.Doc doc : database.loadAll()) {
                JSObject item = new JSObject();
                item.put("collection", doc.collection);
                item.put("id", doc.id);
                item.put("json", doc.json);
                docs.put(item);
            }
            JSObject result = new JSObject();
            result.put("docs", docs);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Couldn't read saved data", e);
        }
    }

    @PluginMethod
    public void apply(PluginCall call) {
        try {
            List<DocDatabase.Doc> puts = new ArrayList<>();
            JSONArray putItems = call.getData().getJSONArray("puts");
            for (int i = 0; i < putItems.length(); i++) {
                JSONObject item = putItems.getJSONObject(i);
                puts.add(new DocDatabase.Doc(item.getString("collection"), item.getString("id"), item.getString("json")));
            }
            List<String[]> deletes = new ArrayList<>();
            JSONArray deleteItems = call.getData().getJSONArray("deletes");
            for (int i = 0; i < deleteItems.length(); i++) {
                JSONObject item = deleteItems.getJSONObject(i);
                deletes.add(new String[] { item.getString("collection"), item.getString("id") });
            }
            database.apply(puts, deletes);
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't save to the phone", e);
        }
    }
}
