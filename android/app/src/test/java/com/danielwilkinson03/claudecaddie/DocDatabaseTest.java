package com.danielwilkinson03.claudecaddie;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import androidx.test.core.app.ApplicationProvider;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class DocDatabaseTest {

    private static DocDatabase open() {
        return new DocDatabase(ApplicationProvider.getApplicationContext());
    }

    private static DocDatabase.Doc doc(String id, String json) {
        return new DocDatabase.Doc("rounds", id, json);
    }

    @Test
    public void keepsChangesAfterReopening() {
        DocDatabase first = open();
        first.apply(List.of(doc("a", "1"), doc("b", "2"), doc("c", "3")), List.of());
        first.apply(List.of(doc("a", "changed")), List.<String[]>of(new String[] { "rounds", "b" }));
        first.close();

        List<DocDatabase.Doc> saved = open().loadAll();
        assertEquals(2, saved.size());
        assertEquals("changed", saved.get(0).json);
        assertEquals("c", saved.get(1).id);
    }

    @Test
    public void readsDocumentsTooBigForOneAndroidRow() {
        String big = "é⛳".repeat(1_500_000);
        open().apply(List.of(doc("big", big)), List.of());
        assertEquals(big, open().loadAll().get(0).json);
    }

    @Test
    public void savesAllOrNothing() {
        DocDatabase database = open();
        database.apply(List.of(doc("a", "1")), List.of());
        assertThrows(
            RuntimeException.class,
            () -> database.apply(List.of(doc("a", "2"), doc("b", null)), List.<String[]>of(new String[] { "rounds", "a" }))
        );
        assertEquals("1", database.loadAll().get(0).json);
        assertEquals(1, database.loadAll().size());
    }
}
