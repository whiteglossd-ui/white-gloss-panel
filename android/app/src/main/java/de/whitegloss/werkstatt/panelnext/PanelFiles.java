package de.whitegloss.werkstatt.panelnext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Parcelable;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/** Native Android upload and download affordances for the real Panel session. */
final class PanelFiles {
    private static final String HOST = "panel.white-gloss.de";
    private static final int CHOOSE_FILE = 4301;
    private static final int SAVE_FILE = 4302;
    private static final int MAX_INPUT_FILES = 80;
    private static final long FILE_LIMIT = 75L * 1024L * 1024L;
    private static final long TRANSFER_LIMIT_MS = 120_000L;
    private static final int CAMERA_GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final Activity activity;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> chooseCallback;
    private File cameraOutput;
    private Uri cameraUri;
    private StagedFile staged;
    private boolean downloading;
    private volatile boolean closed;
    private volatile HttpsURLConnection activeConnection;

    PanelFiles(Activity activity) {
        this.activity = activity;
        File[] entries = activity.getCacheDir().listFiles();
        if (entries != null) {
            long cutoff = System.currentTimeMillis() - 24 * 60 * 60 * 1000L;
            for (File entry : entries) {
                if (entry.getName().matches("wg-panel-[0-9]+\\.tmp") && entry.lastModified() < cutoff) {
                    entry.delete();
                }
            }
        }
    }

    boolean choose(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (closed) {
            callback.onReceiveValue(null);
            return true;
        }
        // A second HTML input must not steal the result of the already open Android picker.
        if (chooseCallback != null) {
            callback.onReceiveValue(null);
            return true;
        }
        chooseCallback = callback;
        boolean multiple = params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        ArrayList<String> types = collectTypes(params.getAcceptTypes());
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        pick.setType(types.size() == 1 ? types.get(0) : "*/*");
        if (types.size() > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        Intent primary = pick;
        if (Build.VERSION.SDK_INT >= 33 && types.size() == 1 && "image/*".equals(types.get(0))) {
            Intent photoPicker = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if (multiple) photoPicker.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX,
                    Math.min(MAX_INPUT_FILES, MediaStore.getPickImagesMaxLimit()));
            if (photoPicker.resolveActivity(activity.getPackageManager()) != null) primary = photoPicker;
        }
        Intent camera = canTakePhoto(types) ? prepareCamera() : null;
        if (camera != null && !multiple && params.isCaptureEnabled()) {
            if (startForResult(camera, CHOOSE_FILE)) return true;
            clearCamera(false);
            camera = null;
        }
        if (camera != null) {
            Intent chooser = Intent.createChooser(primary, multiple ? "Dateien oder Foto auswählen" : "Datei oder Foto auswählen");
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Parcelable[]{camera});
            if (startForResult(chooser, CHOOSE_FILE)) return true;
            clearCamera(false);
        }
        if (!startForResult(primary, CHOOSE_FILE) && (primary == pick || !startForResult(pick, CHOOSE_FILE))) {
            finishChoose(null);
            toast("Die Android-Dateiauswahl ist nicht verfügbar.");
        }
        return true;
    }

    private Intent prepareCamera() {
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        if (intent.resolveActivity(activity.getPackageManager()) == null) return null;
        try {
            cameraOutput = PanelCameraProvider.newOutput(activity);
            cameraUri = PanelCameraProvider.uriFor(cameraOutput);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri).addFlags(CAMERA_GRANTS);
            intent.setClipData(ClipData.newRawUri("White-Gloss Foto", cameraUri));
            return intent;
        } catch (IOException | RuntimeException e) {
            clearCamera(false);
            return null;
        }
    }

    private boolean startForResult(Intent intent, int code) {
        try {
            activity.startActivityForResult(intent, code);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    boolean onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == CHOOSE_FILE) {
            if (resultCode != Activity.RESULT_OK || closed || chooseCallback == null) {
                finishChoose(null);
                return true;
            }
            LinkedHashSet<Uri> uris = new LinkedHashSet<>();
            if (data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int i = 0; i < Math.min(clip.getItemCount(), MAX_INPUT_FILES); i++) {
                        Uri uri = clip.getItemAt(i).getUri();
                        if (isExternalContentUri(uri)) uris.add(uri);
                    }
                }
                Uri single = data.getData();
                if (uris.size() < MAX_INPUT_FILES && isExternalContentUri(single)) uris.add(single);
            }
            if (uris.isEmpty() && cameraOutput != null && cameraOutput.length() > 0) uris.add(cameraUri);
            finishChoose(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
            return true;
        }
        if (requestCode == SAVE_FILE) {
            StagedFile file = staged;
            staged = null;
            Uri destination = data != null ? data.getData() : null;
            if (file != null && resultCode == Activity.RESULT_OK && !closed && isExternalContentUri(destination)) {
                worker.execute(() -> saveToDocument(file, destination));
            } else {
                if (file != null) file.file.delete();
                downloading = false;
            }
            return true;
        }
        return false;
    }

    private void finishChoose(Uri[] uris) {
        ValueCallback<Uri[]> callback = chooseCallback;
        chooseCallback = null;
        boolean keepCamera = uris != null && uris.length == 1 && uris[0].equals(cameraUri);
        clearCamera(keepCamera);
        if (callback != null) callback.onReceiveValue(uris);
    }

    private void clearCamera(boolean keepFile) {
        if (cameraUri != null) {
            try { activity.revokeUriPermission(cameraUri, CAMERA_GRANTS); }
            catch (SecurityException ignored) { /* Stale grants are already unavailable. */ }
            cameraUri = null;
        }
        if (cameraOutput != null) {
            if (!keepFile) cameraOutput.delete();
            cameraOutput = null;
        }
    }

    private static boolean isExternalContentUri(Uri uri) {
        return uri != null && "content".equalsIgnoreCase(uri.getScheme())
                && uri.getAuthority() != null && !PanelCameraProvider.AUTHORITY.equalsIgnoreCase(uri.getAuthority());
    }

    private static ArrayList<String> collectTypes(String[] raw) {
        Set<String> normalized = new LinkedHashSet<>();
        if (raw != null) for (String line : raw) {
            if (line == null) continue;
            for (String item : line.split(",")) {
                String type = item.trim().toLowerCase(Locale.ROOT);
                if (type.startsWith(".")) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
                if ("*/*".equals(type)) return new ArrayList<>();
                if (type != null && type.matches("[a-z0-9.+-]+/[a-z0-9.*+-]+")) normalized.add(type);
            }
        }
        return new ArrayList<>(normalized);
    }

    private static boolean canTakePhoto(ArrayList<String> types) {
        return types.isEmpty() || types.contains("image/*") || types.contains("image/jpeg")
                || types.contains("image/jpg");
    }

    void download(String url, String userAgent, String disposition, String mime, long contentLength) {
        if (closed) return;
        URI origin = trustedUri(url);
        if (origin == null) {
            toast("Diese Datei bitte direkt im Web-Panel speichern.");
            return;
        }
        if (contentLength > FILE_LIMIT) {
            toast("Die Datei ist größer als 75 MB.");
            return;
        }
        if (downloading) {
            toast("Ein Download wird bereits bearbeitet.");
            return;
        }
        downloading = true;
        toast("Datei wird geladen …");
        worker.execute(() -> stageDownload(origin, userAgent, disposition, mime));
    }

    private void stageDownload(URI uri, String userAgent, String disposition, String mime) {
        try {
            StagedFile file = fetch(uri, userAgent, disposition, mime);
            activity.runOnUiThread(() -> askDestination(file));
        } catch (IOException | RuntimeException error) {
            activity.runOnUiThread(() -> {
                downloading = false;
                if (!closed) toast(error instanceof DownloadProblem
                        ? error.getMessage() : "Die Datei konnte nicht geladen werden.");
            });
        }
    }

    private StagedFile fetch(URI initial, String userAgent, String disposition, String mime) throws IOException {
        URI current = initial;
        long deadline = SystemClock.elapsedRealtime() + TRANSFER_LIMIT_MS;
        for (int redirects = 0; redirects <= 4; redirects++) {
            checkOpen(deadline);
            HttpsURLConnection connection = (HttpsURLConnection) current.toURL().openConnection();
            activeConnection = connection;
            try {
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(12_000);
                connection.setReadTimeout(15_000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestProperty("Accept-Encoding", "identity");
                if (isHeaderValue(userAgent)) connection.setRequestProperty("User-Agent", userAgent);
                String cookies = CookieManager.getInstance().getCookie(current.toString());
                if (isHeaderValue(cookies)) connection.setRequestProperty("Cookie", cookies);
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    URI next = null;
                    if (location != null) try { next = trustedUri(current.resolve(location).toString()); }
                    catch (IllegalArgumentException ignored) { /* Refuse malformed redirects. */ }
                    if (next == null) throw new DownloadProblem("Weiterleitungen zu anderen Quellen sind nicht verfügbar.");
                    current = next;
                    continue;
                }
                if (status == 401 || status == 403) throw new DownloadProblem("Bitte melde dich erneut im Panel an.");
                if (status != 200) throw new DownloadProblem("Das Panel konnte die Datei nicht bereitstellen.");
                if (connection.getContentLengthLong() > FILE_LIMIT) throw new DownloadProblem("Die Datei ist größer als 75 MB.");
                String responseMime = normalizedMime(connection.getContentType());
                if ("text/html".equals(responseMime) || "application/xhtml+xml".equals(responseMime)) {
                    throw new DownloadProblem("Der Link enthält keine Datei. Prüfe deine Panel-Anmeldung.");
                }
                String suggested = connection.getHeaderField("Content-Disposition");
                if (suggested == null) suggested = disposition;
                String name = safeName(URLUtil.guessFileName(current.toString(), suggested, responseMime == null ? mime : responseMime));
                String safeMime = safeMime(responseMime, normalizedMime(mime), name);
                if (safeMime == null) throw new DownloadProblem("Dieses Dateiformat bitte direkt im Web-Panel speichern.");
                name = safeExtension(name, safeMime);
                File temporary = File.createTempFile("wg-panel-", ".tmp", activity.getCacheDir());
                boolean complete = false;
                try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(temporary)) {
                    long written = copy(input, output, deadline);
                    if (written == 0) throw new DownloadProblem("Die Datei ist leer.");
                    output.flush();
                    complete = true;
                    return new StagedFile(temporary, name, safeMime);
                } finally {
                    if (!complete) temporary.delete();
                }
            } finally {
                connection.disconnect();
                activeConnection = null;
            }
        }
        throw new DownloadProblem("Zu viele Weiterleitungen beim Download.");
    }

    private void askDestination(StagedFile file) {
        if (closed) {
            file.file.delete();
            return;
        }
        staged = file;
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(file.mime).putExtra(Intent.EXTRA_TITLE, file.name);
        if (!startForResult(create, SAVE_FILE)) {
            staged = null;
            downloading = false;
            file.file.delete();
            toast("Die Android-Speicherauswahl ist nicht verfügbar.");
        }
    }

    private void saveToDocument(StagedFile file, Uri destination) {
        boolean success = false;
        ContentResolver resolver = activity.getContentResolver();
        try (InputStream input = new FileInputStream(file.file);
             OutputStream output = resolver.openOutputStream(destination, "w")) {
            if (output == null) throw new IOException("No document stream");
            copy(input, output, SystemClock.elapsedRealtime() + TRANSFER_LIMIT_MS);
            output.flush();
            success = true;
        } catch (IOException | RuntimeException ignored) {
            success = false;
        } finally {
            file.file.delete();
            if (!success) {
                try { DocumentsContract.deleteDocument(resolver, destination); }
                catch (Exception ignored) { /* Do not hide the original write failure. */ }
            }
            boolean saved = success;
            activity.runOnUiThread(() -> {
                downloading = false;
                if (!closed) toast(saved ? "Datei gespeichert." : "Datei konnte nicht gespeichert werden.");
            });
        }
    }

    private long copy(InputStream input, OutputStream output, long deadline) throws IOException {
        long bytes = 0;
        byte[] buffer = new byte[32 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1) {
            checkOpen(deadline);
            bytes += read;
            if (bytes > FILE_LIMIT) throw new DownloadProblem("Die Datei ist größer als 75 MB.");
            output.write(buffer, 0, read);
        }
        return bytes;
    }

    private void checkOpen(long deadline) throws IOException {
        if (closed || Thread.currentThread().isInterrupted()) throw new IOException("Download cancelled");
        if (SystemClock.elapsedRealtime() > deadline) throw new DownloadProblem("Der Download hat zu lange gedauert.");
    }

    private void toast(String message) {
        Toast.makeText(activity, message, android.widget.Toast.LENGTH_SHORT).show();
    }

    void close() {
        closed = true;
        finishChoose(null);
        if (staged != null) { staged.file.delete(); staged = null; }
        HttpsURLConnection connection = activeConnection;
        worker.shutdownNow();
        if (connection != null) {
            // Some Android implementations can block on disconnect while a read is in progress.
            Thread cleanup = new Thread(connection::disconnect, "wg-panel-download-close");
            cleanup.setDaemon(true);
            cleanup.start();
        }
    }

    static URI trustedUri(String input) {
        if (input == null || input.length() > 8192) return null;
        try {
            URI uri = new URI(input);
            return "https".equalsIgnoreCase(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost())
                    && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443) ? uri : null;
        } catch (URISyntaxException | IllegalArgumentException e) {
            return null;
        }
    }

    private static boolean isHeaderValue(String value) {
        return value != null && !value.isEmpty() && value.indexOf('\r') == -1 && value.indexOf('\n') == -1;
    }

    private static String normalizedMime(String mime) {
        return mime == null ? null : mime.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
    }

    private static String safeName(String name) {
        if (name == null) return "White-Gloss-Datei";
        String cleaned = name.replaceAll("[\\p{Cntrl}\\p{Cf}\\\\/:*?\"<>|]", "_").trim().replaceAll("^\\.+", "");
        if (cleaned.isEmpty()) return "White-Gloss-Datei";
        if (cleaned.length() <= 110) return cleaned;
        int dot = cleaned.lastIndexOf('.');
        return dot > 0 && cleaned.length() - dot <= 12
                ? cleaned.substring(0, 95) + cleaned.substring(dot) : cleaned.substring(0, 105);
    }

    private static String safeMime(String response, String declared, String name) {
        if (allowedMime(response)) return response;
        if (response != null && !response.isEmpty() && !"application/octet-stream".equals(response)) return null;
        if (allowedMime(declared)) return declared;
        int dot = name.lastIndexOf('.');
        if (dot < 0) return null;
        String ext = name.substring(dot + 1).toLowerCase(Locale.ROOT);
        String guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return allowedMime(guessed) ? guessed : null;
    }

    private static String safeExtension(String name, String mime) {
        MimeTypeMap map = MimeTypeMap.getSingleton();
        int dot = name.lastIndexOf('.');
        if (dot >= 0) {
            String extension = name.substring(dot + 1).toLowerCase(Locale.ROOT);
            if (mime.equals(map.getMimeTypeFromExtension(extension)) ||
                    ("application/x-zip-compressed".equals(mime) && "zip".equals(extension))) return name;
            if (extension.matches("[a-z0-9]{1,12}")) name = name.substring(0, dot);
        }
        String extension = "application/x-zip-compressed".equals(mime) ? "zip" : map.getExtensionFromMimeType(mime);
        return name + "." + (extension != null ? extension : "download");
    }

    private static boolean allowedMime(String type) {
        if (type == null) return false;
        switch (type) {
            case "application/pdf": case "application/zip": case "application/x-zip-compressed":
            case "application/xml": case "text/xml": case "text/plain": case "text/csv":
            case "message/rfc822": case "application/msword": case "application/vnd.ms-excel":
            case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
            case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
            case "image/jpeg": case "image/png": case "image/gif": case "image/webp":
            case "image/avif": case "image/heic": case "image/heif": case "image/tiff": case "image/bmp":
            case "video/mp4": case "video/webm": case "audio/mpeg": case "audio/mp4":
            case "audio/ogg": case "audio/wav": case "audio/webm": return true;
            default: return false;
        }
    }

    private static final class DownloadProblem extends IOException {
        private static final long serialVersionUID = 1L;
        DownloadProblem(String message) { super(message); }
    }

    private static final class StagedFile {
        final File file;
        final String name;
        final String mime;
        StagedFile(File file, String name, String mime) { this.file = file; this.name = name; this.mime = mime; }
    }
}
