package com.danielwilkinson03.claudecaddie;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.ArrayList;
import java.util.List;

/** One table of JSON documents. Their shape, and upgrades to it, belong to src/storage in the web code. */
class DocDatabase extends SQLiteOpenHelper {

    static final String FILE = "docstore.db";
    // Android can't read a row over about 2 MB in one go, so long documents are read in pieces.
    private static final int PIECE = 200_000;

    static class Doc {

        final String collection;
        final String id;
        final String json;

        Doc(String collection, String id, String json) {
            this.collection = collection;
            this.id = id;
            this.json = json;
        }
    }

    DocDatabase(Context context) {
        super(context, FILE, null, 1);
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        // Finish writing to disk before reporting success, so a dead battery can't lose a saved shot.
        db.execSQL("PRAGMA synchronous=FULL");
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE docs (collection TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (collection, id))"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {
        throw new IllegalStateException("No upgrade from " + from + " to " + to);
    }

    synchronized List<Doc> loadAll() {
        SQLiteDatabase db = getWritableDatabase();
        List<Doc> docs = new ArrayList<>();
        try (Cursor keys = db.rawQuery("SELECT collection, id FROM docs ORDER BY rowid", null)) {
            while (keys.moveToNext()) {
                String collection = keys.getString(0);
                String id = keys.getString(1);
                docs.add(new Doc(collection, id, readJson(db, collection, id)));
            }
        }
        return docs;
    }

    private static String readJson(SQLiteDatabase db, String collection, String id) {
        StringBuilder json = new StringBuilder();
        for (int start = 1; ; start += PIECE) {
            String sql = "SELECT substr(json, " + start + ", " + PIECE + ") FROM docs WHERE collection = ? AND id = ?";
            try (Cursor piece = db.rawQuery(sql, new String[] { collection, id })) {
                String text = piece.moveToFirst() ? piece.getString(0) : "";
                if (text.isEmpty()) return json.toString();
                json.append(text);
            }
        }
    }

    /** All or nothing. */
    synchronized void apply(List<Doc> puts, List<String[]> deletes) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (String[] key : deletes) db.delete("docs", "collection = ? AND id = ?", key);
            for (Doc doc : puts) {
                ContentValues row = new ContentValues();
                row.put("json", doc.json);
                // Update in place first, so a document keeps its position when it is saved again.
                if (db.update("docs", row, "collection = ? AND id = ?", new String[] { doc.collection, doc.id }) == 0) {
                    row.put("collection", doc.collection);
                    row.put("id", doc.id);
                    db.insertOrThrow("docs", null, row);
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
