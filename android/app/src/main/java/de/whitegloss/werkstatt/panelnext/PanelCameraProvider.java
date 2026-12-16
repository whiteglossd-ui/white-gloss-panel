package de.whitegloss.werkstatt.panelnext;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;

/** Serves only an explicitly granted, temporary camera output, never app files. */
public final class PanelCameraProvider extends ContentProvider {
    static final String AUTHORITY = "de.whitegloss.werkstatt.panelnext.camera";
    private static final String DIRECTORY = "panel-camera";
    private static final String PHOTO_NAME = "photo-[a-zA-Z0-9_-]{1,55}\\.jpg";

    static File newOutput(Context context) throws IOException {
        File directory = new File(context.getCacheDir(), DIRECTORY);
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IOException("Camera cache unavailable");
        }
        prune(directory);
        return File.createTempFile("photo-", ".jpg", directory);
    }

    static Uri uriFor(File file) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
                .appendPath(file.getName()).build();
    }

    private static void prune(File directory) {
        File[] entries = directory.listFiles();
        if (entries == null) return;
        long cutoff = System.currentTimeMillis() - 24 * 60 * 60 * 1000L;
        for (File file : entries) {
            if (file.getName().matches(PHOTO_NAME) && file.lastModified() < cutoff) file.delete();
        }
    }

    private File resolve(Uri uri) throws FileNotFoundException {
        if (uri == null || !"content".equals(uri.getScheme()) || !AUTHORITY.equals(uri.getAuthority())) {
            throw new FileNotFoundException("Invalid camera URI");
        }
        List<String> segments = uri.getPathSegments();
        if (segments.size() != 1 || !segments.get(0).matches(PHOTO_NAME)) {
            throw new FileNotFoundException("Invalid camera output");
        }
        try {
            File dir = new File(getContext().getCacheDir(), DIRECTORY).getCanonicalFile();
            File file = new File(dir, segments.get(0)).getCanonicalFile();
            if (!dir.equals(file.getParentFile()) || !file.isFile()) {
                throw new FileNotFoundException("Camera output not found");
            }
            return file;
        } catch (IOException e) {
            throw new FileNotFoundException("Camera output not available");
        }
    }

    @Override public boolean onCreate() { return true; }

    @Override public String getType(Uri uri) {
        try {
            resolve(uri);
            return "image/jpeg";
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolve(uri);
        if ("r".equals(mode)) {
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        }
        if ("w".equals(mode) || "wt".equals(mode) || "rw".equals(mode) || "rwt".equals(mode)) {
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
        }
        throw new FileNotFoundException("Unsupported camera output mode");
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection,
                                  String[] selectionArgs, String sortOrder) {
        String[] columns = projection != null ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns);
        try {
            File file = resolve(uri);
            Object[] row = new Object[columns.length];
            for (int i = 0; i < columns.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = file.getName();
                if (OpenableColumns.SIZE.equals(columns[i])) row[i] = file.length();
            }
            cursor.addRow(row);
        } catch (FileNotFoundException ignored) {
            // Return an empty cursor for stale grants.
        }
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Camera output only");
    }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException("Camera output only");
    }
    @Override public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException("Camera output only");
    }
}
