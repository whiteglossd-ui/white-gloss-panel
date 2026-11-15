import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID, randomBytes } from "node:crypto";
import { readFile, readdir, writeFile, mkdir, mkdtemp } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

// Run directly against both repositories. No listener, real credentials or live data.
if (Number(process.versions.node.split(".")[0]) < 24)
  throw Error("Node.js 24 oder neuer ist erforderlich.");
const panelDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const websiteDir = resolve(
  process.env.WHITE_GLOSS_WEBSITE_DIR ||
    resolve(panelDir, "../glanz-buchung-meister"),
);
const outputDir = process.env.WHITE_GLOSS_JOURNEY_OUTPUT_DIR
  ? resolve(process.env.WHITE_GLOSS_JOURNEY_OUTPUT_DIR)
  : await mkdtemp(join(tmpdir(), "white-gloss-journey-"));
await mkdir(outputDir, { recursive: true });
const websiteModule = (path) =>
  import(pathToFileURL(resolve(websiteDir, path)).href);
const panelModule = (path) =>
  import(pathToFileURL(resolve(panelDir, path)).href);
const { saveRundumInquiry, saveTextInquiry } = await websiteModule(
  "src/lib/rundum-workflow.ts",
);
const { saveBookingRequest } = await websiteModule(
  "src/lib/booking-workflow.ts",
);
const { createRequestUploadCapability } = await websiteModule(
  "src/lib/booking-upload-capability.ts",
);
const { deliverPanelIntake } = await websiteModule("src/lib/panel-intake.ts");
const { PanelDatabase } = await panelModule("server/storage.mjs");
const { createApplication } = await panelModule("server/application.mjs");
const { digest } = await panelModule("server/auth.mjs");
const { setting, protect } = await panelModule("src/worker.mjs");
const { deliverWebsiteReceipts } = await panelModule(
  "server/website-receipts.mjs",
);
const { deliverCustomerCodes } = await panelModule("server/customer-auth.mjs");
const { chatNotificationsSettled } = await panelModule("server/chat.mjs");
const requireWebsite = createRequire(
  pathToFileURL(resolve(websiteDir, "package.json")),
);
const { PGlite } = await import(
  pathToFileURL(requireWebsite.resolve("@electric-sql/pglite")).href
);
const origin = "https://panel.white-gloss.de",
  secret = "synthetic-cross-repository-hub-token-with-at-least-32-characters";
const previousFetch = globalThis.fetch,
  previousHub = process.env.HUB_SYNC_TOKEN,
  previousBackend = process.env.BOOKING_OPERATIONS;
const checks = [],
  http = [],
  providerAttempts = [],
  files = new Map();
let mode = "ok",
  handoffs = 0,
  losePanelReply = false;
const mark = (name) => {
  checks.push(name);
  console.log("PASS " + name);
};
const pg = new PGlite({ parsers: { 1082: (v) => v, 20: Number } });
function wrap(db, transaction) {
  const sql = async (strings, ...args) =>
    (
      await db.query(
        strings.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""),
        args,
      )
    ).rows;
  sql.query = async (text, args = []) => (await db.query(text, args)).rows;
  sql.transaction = transaction ?? ((fn) => fn(sql));
  return sql;
}
const sql = wrap(pg, (fn) => pg.transaction((tx) => fn(wrap(tx))));
const env = {
  DB: new PanelDatabase(":memory:"),
  PANEL_ORIGIN: origin,
  OWNER_EMAIL_SHA256: digest("owner@example.invalid"),
  CONFIG_KEY: Buffer.alloc(32, 8).toString("base64"),
  ASSETS: {
    fetch: async () => new Response("synthetic isolated customer shell"),
  },
  BUCKET: {
    async put(id, bytes, options) {
      files.set(id, {
        body: new Uint8Array(bytes),
        httpMetadata: options?.httpMetadata ?? {},
      });
    },
    async get(id) {
      return files.get(id) ?? null;
    },
    async delete(id) {
      files.delete(id);
    },
  },
};
const input = (email = "journey@example.invalid") => ({
  idempotencyKey: randomUUID(),
  name: "Synthetic Rundum journey",
  email,
  phone: "",
  vehicleMake: "Testmarke",
  vehicleModel: "Testmodell",
  services: [
    "Fahrzeugaufbereitung",
    "Dellenentfernung",
    "Smart Repair",
    "Lackierarbeiten",
    "Felgenreparatur",
    "Brandlochreparatur",
    "Beratung / noch unsicher",
  ],
  text: "Prüfung aller Angaben: " + "ä".repeat(1900),
  pickupRequested: true,
  date: "2999-05-14",
  privacy: true,
});
let app;
async function call(path, { data, cookie, method, headers = {}, bytes } = {}) {
  const response = await app.fetch(
    new Request(origin + path, {
      method: method ?? (data !== undefined || bytes ? "POST" : "GET"),
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: data !== undefined ? JSON.stringify(data) : bytes,
    }),
  );
  http.push({
    method: method ?? (data !== undefined || bytes ? "POST" : "GET"),
    path: path.replace(/\/[a-f0-9]{64}(?=\/|$)/g, "/[redacted]"),
    status: response.status,
  });
  return response;
}
const cookieFrom = (r) => r.headers.get("set-cookie")?.split(";")[0];
async function jsonOk(response) {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
async function ownerCookie() {
  const raw = randomBytes(32).toString("hex");
  await env.DB.prepare("INSERT INTO auth_sessions VALUES(?,?,?,?)")
    .bind(
      digest(raw),
      "owner@example.invalid",
      Date.now() + 3600000,
      Date.now(),
    )
    .run();
  return "__Host-wg-session=" + raw;
}
const counts = async () => ({
  orders: (await env.DB.prepare("SELECT count(*) n FROM orders").first()).n,
  customers: (await env.DB.prepare("SELECT count(*) n FROM customers").first())
    .n,
});
try {
  process.env.HUB_SYNC_TOKEN = secret;
  process.env.BOOKING_OPERATIONS = "panel";
  for (const name of (await readdir(resolve(websiteDir, "migrations")))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await pg.exec(
      await readFile(resolve(websiteDir, "migrations", name), "utf8"),
    );
  app = await createApplication(env);
  for (const [key, value] of Object.entries({
    numberAudit: true,
    hubKey: await protect(env, secret),
    hubVerified: true,
    websiteBaseline: { maxId: 0 },
    resendKey: await protect(env, "synthetic-provider-key"),
    emailVerified: true,
    sendApproved: true,
    sender: "Synthetic <sender@example.invalid>",
  }))
    await setting(env, key, value);
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(
      typeof url,
      "string",
      "only string fetch destinations are expected",
    );
    if (url === origin + "/api/website/intake") {
      handoffs++;
      const response = await app.fetch(new Request(url, options));
      http.push({
        method: "POST",
        path: "/api/website/intake",
        status: response.status,
      });
      if (losePanelReply) {
        losePanelReply = false;
        throw Error("synthetic response lost after panel commit");
      }
      return response;
    }
    assert.equal(
      url,
      "https://api.resend.com/emails",
      "unexpected outbound fetch blocked",
    );
    const body = JSON.parse(options.body);
    for (const recipient of body.to)
      assert.match(recipient, /@[^@]+\.invalid$/, "only synthetic recipients");
    providerAttempts.push({
      body,
      key: new Headers(options.headers).get("idempotency-key"),
      mode,
    });
    if (mode === "outage") throw Error("synthetic network outage");
    return Response.json({
      id: "synthetic-provider-" + providerAttempts.length,
    });
  };
  const data = input(),
    [first, replay] = await Promise.all([
      saveRundumInquiry(sql, data),
      saveRundumInquiry(sql, data),
    ]);
  assert.equal(first.booking.id, replay.booking.id);
  assert.equal((await sql`select count(*) n from bookings`)[0].n, 1);
  assert.equal((await sql`select count(*) n from booking_photos`)[0].n, 0);
  mark(
    "Website: Rundum ohne Fotos; gleichzeitiger Doppelklick speichert genau eine Anfrage",
  );
  const firstHandoff = await deliverPanelIntake(sql, Number(first.booking.id));
  assert.equal(firstHandoff.panelSaved, true);
  assert.equal(firstHandoff.emailStatus, "accepted");
  assert.match(firstHandoff.reference, /^WG-\d+$/);
  assert.deepEqual(await counts(), { orders: 1, customers: 1 });
  const saved = JSON.parse(
      (await env.DB.prepare("SELECT data FROM orders").first()).data,
    ),
    source = saved.source;
  assert.equal(source.name, data.name);
  assert.equal(source.email, data.email);
  assert.equal(source.phone, "");
  assert.equal(source.vehicleMake, data.vehicleMake);
  assert.equal(source.vehicleModel, data.vehicleModel);
  assert.equal(source.note, data.text);
  assert.deepEqual(source.requestedServices, data.services);
  assert.equal(source.pickupRequested, true);
  assert.equal(source.desiredDate, data.date);
  assert.equal(source.requestKind, "rundum-service");
  assert.equal(saved.status, "Preise prüfen");
  assert.equal(saved.appointment, undefined);
  mark(
    "Website → tatsächliche Panel-Anwendung: alle Felder vollständig; Wunschtermin bleibt unverbindlich",
  );
  assert.equal(providerAttempts.length, 1);
  const receipt = providerAttempts[0].body;
  assert.deepEqual(receipt.to, [data.email]);
  assert.equal(receipt.attachments, undefined);
  assert.match(receipt.text, /keinen verbindlichen Auftrag oder Termin/);
  const urls = [...receipt.text.matchAll(/https:\/\/[^\s]+/g)].map((m) => m[0]),
    setupUrls = urls.filter((u) => u.includes("#setup="));
  assert.equal(setupUrls.length, 1);
  const setupUrl = new URL(setupUrls[0]);
  assert.equal(setupUrl.origin, origin);
  assert.equal(setupUrl.pathname, "/auth/customer");
  assert.equal(setupUrl.search, "");
  const token = new URLSearchParams(setupUrl.hash.slice(1)).get("setup");
  assert.match(token, /^[a-f0-9]{64}$/);
  mark(
    "Eine kombinierte deutsche Eingangsbestätigung mit einem Einrichtungslink; kein PDF; nur Anbieterannahme",
  );
  const again = await saveRundumInquiry(sql, data);
  await Promise.all([
    deliverPanelIntake(sql, Number(again.booking.id)),
    deliverPanelIntake(sql, Number(again.booking.id)),
  ]);
  assert.equal(handoffs, 1);
  assert.equal(providerAttempts.length, 1);
  mark(
    "Wiederholtes Absenden und Übertragen erzeugt weder Panel-Duplikat noch weitere E-Mail",
  );
  const landing = await app.fetch(new Request(setupUrl));
  assert.equal(landing.status, 200);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT state FROM auth_customer_setup_links",
      ).first()
    ).state,
    "active",
  );
  const grant = await call("/auth/customer/link", { data: { token } });
  await jsonOk(grant);
  const setupCookie = cookieFrom(grant);
  assert.match(
    grant.headers.get("set-cookie"),
    /HttpOnly; Secure; SameSite=Strict/,
  );
  assert.equal(
    (await call("/api/portal/me", { cookie: setupCookie })).status,
    401,
  );
  assert.equal(
    (await call("/auth/customer/link", { data: { token } })).status,
    401,
  );
  mark(
    "Öffnen verbraucht den Link nicht; einmalige Einrichtungssitzung erlaubt noch keinen Kundendatenzugriff",
  );
  const password = "A synthetic permanent customer password";
  await jsonOk(
    await call("/auth/customer/password", {
      cookie: setupCookie,
      data: { password, confirmation: password },
    }),
  );
  assert.equal(
    (
      await call("/auth/customer/password", {
        cookie: setupCookie,
        data: { password, confirmation: password },
      })
    ).status,
    401,
  );
  const login = await call("/auth/customer/login", {
    data: { email: data.email, password, remember: true },
  });
  await jsonOk(login);
  const customerCookie = cookieFrom(login);
  assert.match(
    login.headers.get("set-cookie"),
    /HttpOnly; Secure; SameSite=Lax/,
  );
  const page = await call("/kunde", { cookie: customerCookie });
  assert.equal(page.status, 200);
  const portal = await jsonOk(
    await call("/api/portal/me", { cookie: customerCookie }),
  );
  assert.equal(portal.customer.email, data.email);
  assert.equal(portal.orders.length, 1);
  assert.equal(portal.orders[0].id, saved.id);
  assert.equal(portal.orders[0].inquiry.note, data.text);
  assert.equal(portal.orders[0].package, "Rundum-Service");
  assert.equal(portal.orders[0].inquiry.requestKind, "rundum-service");
  assert.deepEqual(portal.orders[0].inquiry.requestedServices, data.services);
  assert.equal(portal.orders[0].inquiry.pickupRequested, true);
  assert.equal(portal.orders[0].inquiry.vehicleMake, data.vehicleMake);
  assert.equal(portal.orders[0].inquiry.vehicleModel, data.vehicleModel);
  assert.equal(portal.orders[0].inquiry.desiredDate, data.date);
  assert.equal(portal.orders[0].appointment, null);
  assert.match(portal.orders[0].statusText, /Partnerbetrieben/);
  mark(
    "Selbst gewähltes Passwort → sichere gemerkte Sitzung → /kunde → eigene vollständige Rundum-Anfrage",
  );
  const chat = await jsonOk(
    await call("/api/portal/o/" + saved.id + "/chat", {
      cookie: customerCookie,
      data: {},
    }),
  );
  assert.equal(chat.available, true);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=",
    "base64",
  );
  const file = await jsonOk(
    await call(chat.base + "/file?name=Testfoto.png", {
      cookie: customerCookie,
      headers: { "content-type": "image/png" },
      bytes: png,
    }),
  );
  const stored = await env.DB.prepare(
    "SELECT order_id,mime,size FROM assets WHERE id=?",
  )
    .bind(file.id)
    .first();
  assert.equal(stored.order_id, saved.id);
  assert.equal(stored.mime, "image/png");
  assert.equal(stored.size, png.length);
  const message = await jsonOk(
    await call(chat.base + "/message", {
      cookie: customerCookie,
      data: {
        text: "Synthetic photo for my request",
        files: [file.id],
        clientId: "cross-repo-photo-one",
      },
    }),
  );
  const photoUrl = message.message.files[0].url;
  const download = await call(photoUrl, { cookie: customerCookie });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
  assert.equal((await call(photoUrl)).status, 401);
  const bad = await call(chat.base + "/file", {
    cookie: customerCookie,
    headers: { "content-type": "image/png" },
    bytes: Buffer.alloc(70),
  });
  assert.equal(bad.status, 415);
  assert.match((await bad.json()).error, /Dateiinhalt/);
  assert.equal(
    (
      await call(chat.base + "/file", {
        cookie: customerCookie,
        headers: {
          "content-type": "image/png",
          "content-length": String(15 * 1024 * 1024 + 1),
        },
        bytes: png,
      })
    ).status,
    413,
  );
  mark(
    "Panel-Foto hoch- und heruntergeladen, exakt zugeordnet; unangemeldeter Zugriff sowie falsche und zu große Dateien abgewiesen",
  );
  const foreignData = input("foreign@example.invalid"),
    foreignBooking = await saveRundumInquiry(sql, foreignData);
  await deliverPanelIntake(sql, Number(foreignBooking.booking.id));
  const foreign = JSON.parse(
    (
      await env.DB.prepare("SELECT data FROM orders WHERE website_id=?")
        .bind(String(foreignBooking.booking.id))
        .first()
    ).data,
  );
  assert.equal(
    (
      await call("/api/portal/o/" + foreign.id + "/chat", {
        cookie: customerCookie,
        data: {},
      })
    ).status,
    403,
  );
  const afterForeign = await jsonOk(
    await call("/api/portal/me", { cookie: customerCookie }),
  );
  assert.equal(afterForeign.orders.length, 1);
  assert.equal(
    (await call("/api/state", { cookie: customerCookie })).status,
    403,
  );
  mark(
    "Fremde Anfrage im Kundenbereich ausgeblendet und per direkter ID gesperrt; Betreiber-API gesperrt",
  );
  const credentialBefore = await env.DB.prepare(
      "SELECT * FROM auth_customer_credentials WHERE email=?",
    )
      .bind(data.email)
      .first(),
    existing = input(data.email),
    existingBooking = await saveRundumInquiry(sql, existing);
  await deliverPanelIntake(sql, Number(existingBooking.booking.id));
  const existingReceipt = providerAttempts.at(-1).body;
  assert.doesNotMatch(existingReceipt.text, /#setup=/);
  assert.match(existingReceipt.text, /E-Mail-Adresse und Ihrem Passwort/);
  assert.deepEqual(
    await env.DB.prepare(
      "SELECT * FROM auth_customer_credentials WHERE email=?",
    )
      .bind(data.email)
      .first(),
    credentialBefore,
  );
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT count(*) n FROM customers WHERE lower(json_extract(data,'$.email'))=?",
      )
        .bind(data.email)
        .first()
    ).n,
    1,
  );
  mark(
    "Bestehender Kunde mit Passwort wiederverwendet; normaler Login-Link; Passwort unverändert",
  );
  const normal = {
    idempotencyKey: randomUUID(),
    name: "Synthetic normal booking",
    email: "normal@example.invalid",
    phone: "+490000000000",
    street: "Testweg 1",
    postalCode: "72160",
    town: "Horb",
    vehicleMake: "Testmarke",
    vehicleModel: "Testmodell",
    date: "2999-04-01",
    slot: "09:00",
    note: "Normal booking without photos",
    packageId: "basis",
    classId: "kompakt",
    extraIds: [],
    citySlug: "",
    kind: "booking",
    privacy: true,
  };
  const normalBooking = await saveBookingRequest(
    sql,
    normal,
    createRequestUploadCapability(normal.idempotencyKey),
  );
  await deliverPanelIntake(sql, Number(normalBooking.booking.id));
  const normalOrder = JSON.parse(
    (
      await env.DB.prepare("SELECT data FROM orders WHERE website_id=?")
        .bind(String(normalBooking.booking.id))
        .first()
    ).data,
  );
  assert.equal(normalOrder.source.requestKind, "booking");
  assert.equal(normalOrder.source.note, normal.note);
  assert.equal((await sql`select count(*) n from booking_photos`)[0].n, 0);
  mark(
    "Bestehende normale Paketbuchung ohne Fotos vollständig ins Panel übertragen",
  );
  const generic = await saveTextInquiry(sql, {
    requestId: randomUUID(),
    name: "Synthetic generic",
    email: "generic@example.invalid",
    phone: "",
    title: "Service-Beratung",
    text: "Generic request without photos",
    privacy: true,
  });
  await deliverPanelIntake(sql, Number(generic.booking.id));
  const genericOrder = JSON.parse(
    (
      await env.DB.prepare("SELECT data FROM orders WHERE website_id=?")
        .bind(String(generic.booking.id))
        .first()
    ).data,
  );
  assert.equal(genericOrder.source.requestKind, "service-inquiry");
  assert.match(genericOrder.source.note, /Generic request without photos/);
  mark(
    "Allgemeine öffentliche Leistungsanfrage ohne Fotos ins Panel übertragen",
  );
  const lost = input("lost-response@example.invalid"),
    lostBooking = await saveRundumInquiry(sql, lost),
    lostBefore = await counts(),
    lostMailCount = providerAttempts.length;
  losePanelReply = true;
  const unknownHandoff = await deliverPanelIntake(
    sql,
    Number(lostBooking.booking.id),
  );
  assert.equal(unknownHandoff.panelSaved, false);
  assert.equal((await counts()).orders, lostBefore.orders + 1);
  assert.equal(providerAttempts.length, lostMailCount + 1);
  const recoveredHandoff = await deliverPanelIntake(
    sql,
    Number(lostBooking.booking.id),
  );
  assert.equal(recoveredHandoff.panelSaved, true);
  assert.equal((await counts()).orders, lostBefore.orders + 1);
  assert.equal(providerAttempts.length, lostMailCount + 1);
  mark(
    "Verlorene Übergabeantwort nach Panel-Speicherung: Wiederholung erkennt dieselbe Anfrage ohne weitere E-Mail",
  );
  const foreignBefore = await counts(),
    foreignRepeat = input(foreignData.email),
    foreignAgain = await saveRundumInquiry(sql, foreignRepeat);
  await deliverPanelIntake(sql, Number(foreignAgain.booking.id));
  assert.equal((await counts()).customers, foreignBefore.customers);
  assert.equal((await counts()).orders, foreignBefore.orders + 1);
  assert.match(providerAttempts.at(-1).body.text, /#setup=/);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT count(*) n FROM auth_customer_credentials WHERE email=?",
      )
        .bind(foreignData.email)
        .first()
    ).n,
    0,
  );
  const foreignSetup = new URL(
      [...providerAttempts.at(-1).body.text.matchAll(/https:\/\/[^\s]+/g)]
        .map((m) => m[0])
        .find((u) => u.includes("#setup=")),
    ),
    expiredToken = new URLSearchParams(foreignSetup.hash.slice(1)).get("setup");
  await env.DB.prepare(
    "UPDATE auth_customer_setup_links SET expires_at=? WHERE token_hash=?",
  )
    .bind(Date.now() - 1, digest(expiredToken))
    .run();
  assert.equal(
    (await call("/auth/customer/link", { data: { token: expiredToken } }))
      .status,
    401,
  );
  await jsonOk(
    await call("/auth/customer/request", {
      data: { email: foreignData.email, purpose: "setup" },
    }),
  );
  await deliverCustomerCodes(env);
  const freshCode = /\n\n(\d{6})\n\n/.exec(
    providerAttempts.at(-1).body.text,
  )?.[1];
  assert.match(freshCode, /^\d{6}$/);
  const freshGrant = await call("/auth/customer/verify", {
    data: { email: foreignData.email, code: freshCode },
  });
  await jsonOk(freshGrant);
  await jsonOk(
    await call("/auth/customer/password", {
      cookie: cookieFrom(freshGrant),
      data: { password, confirmation: password },
    }),
  );
  const foreignLogin = await call("/auth/customer/login", {
    data: { email: foreignData.email, password },
  });
  await jsonOk(foreignLogin);
  const foreignPortal = await jsonOk(
    await call("/api/portal/me", { cookie: cookieFrom(foreignLogin) }),
  );
  assert.equal(foreignPortal.orders.length, 2);
  assert.equal(
    (await call(photoUrl, { cookie: cookieFrom(foreignLogin) })).status,
    403,
  );
  mark(
    "Bestehender Kunde ohne Passwort wiederverwendet; abgelaufener Link gesperrt; neue sichere Einrichtung zeigt beide eigenen Anfragen",
  );
  mode = "outage";
  const outage = input("outage@example.invalid"),
    outageBooking = await saveRundumInquiry(sql, outage),
    beforeAttempt = providerAttempts.length;
  const outageResult = await deliverPanelIntake(
    sql,
    Number(outageBooking.booking.id),
  );
  assert.equal(outageResult.panelSaved, true);
  assert.equal(outageResult.emailStatus, "unknown");
  const outageOrder = JSON.parse(
    (
      await env.DB.prepare("SELECT data FROM orders WHERE website_id=?")
        .bind(String(outageBooking.booking.id))
        .first()
    ).data,
  );
  assert.ok(outageOrder.id);
  const failedAttempt = providerAttempts[beforeAttempt];
  mode = "ok";
  await deliverWebsiteReceipts(env, Date.now() + 120000, outageOrder.id);
  const recovered = providerAttempts.at(-1);
  assert.equal(recovered.key, failedAttempt.key);
  assert.deepEqual(recovered.body, failedAttempt.body);
  const job = await env.DB.prepare(
    "SELECT state,provider_id FROM jobs WHERE order_id=? AND kind='website-receipt'",
  )
    .bind(outageOrder.id)
    .first();
  assert.equal(job.state, "sent");
  assert.ok(job.provider_id);
  await deliverPanelIntake(sql, Number(outageBooking.booking.id));
  assert.equal(providerAttempts.length, beforeAttempt + 2);
  mark(
    "E-Mail-Ausfall erhält gespeicherte Anfrage; erneuter Versand mit identischem Inhalt und Schlüssel; kein Duplikat",
  );
  const logout = await call("/auth/logout", {
    cookie: customerCookie,
    data: {},
  });
  assert.equal(logout.status, 200);
  assert.equal(
    (await call("/api/portal/me", { cookie: customerCookie })).status,
    401,
  );
  const relogin = await call("/auth/customer/login", {
    data: { email: data.email, password },
  });
  await jsonOk(relogin);
  assert.equal(
    (await call("/api/portal/me", { cookie: cookieFrom(relogin) })).status,
    200,
  );
  mark(
    "Abmelden widerruft die Sitzung; erneute Anmeldung mit Passwort funktioniert",
  );
  // Explicit password reset keeps the existing account and requires email proof.
  const resetStart = await call("/auth/customer/request", {
    data: { email: data.email, purpose: "reset" },
  });
  await jsonOk(resetStart);
  const resetBefore = providerAttempts.length;
  await deliverCustomerCodes(env);
  assert.equal(providerAttempts.length, resetBefore + 1);
  const code = /\n\n(\d{6})\n\n/.exec(providerAttempts.at(-1).body.text)?.[1];
  assert.match(code, /^\d{6}$/);
  const resetGrant = await call("/auth/customer/verify", {
    data: { email: data.email, code },
  });
  await jsonOk(resetGrant);
  const newPassword = "A changed synthetic permanent password";
  await jsonOk(
    await call("/auth/customer/password", {
      cookie: cookieFrom(resetGrant),
      data: { password: newPassword, confirmation: newPassword },
    }),
  );
  assert.equal(
    (
      await call("/auth/customer/login", {
        data: { email: data.email, password },
      })
    ).status,
    401,
  );
  await jsonOk(
    await call("/auth/customer/login", {
      data: { email: data.email, password: newPassword },
    }),
  );
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT count(*) n FROM auth_customer_credentials WHERE email=?",
      )
        .bind(data.email)
        .first()
    ).n,
    1,
  );
  mark(
    "Passwort vergessen prüft E-Mail-Besitz, ändert das Passwort und erhält genau ein Konto",
  );
  await chatNotificationsSettled();
  const summary = {
    at: new Date().toISOString(),
    passed: checks.length,
    checks,
    http,
    handoffs,
    providerAttempts: providerAttempts.length,
    finalCounts: await counts(),
    websiteBookings: (await sql`select count(*) n from bookings`)[0].n,
    websitePhotos: (await sql`select count(*) n from booking_photos`)[0].n,
    panelPhotos: (await env.DB.prepare("SELECT count(*) n FROM assets").first())
      .n,
    limits: [
      "Integration direkt im Prozess, ohne lauschenden Server und ohne Browser.",
      "Echte Website-Speicher-/Übergabefunktionen und Migrationen; echte Panel-Routen und SQLite.",
      "E-Mail-Anbieter abgefangen: Annahmeantwort synthetisch; tatsächliche Zustellung ungeprüft.",
      "Alle Kundendaten liegen ausschließlich in isoliertem Speicher; Adressen enden auf .invalid.",
      "Die /kunde-HTML-Antwort verwendet einen synthetischen Adapter für statische Dateien; keine visuelle Renderprüfung.",
    ],
  };
  await writeFile(
    resolve(outputDir, "cross-repo-results.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  await writeFile(
    resolve(outputDir, "cross-repo-results.md"),
    "# Repositoryübergreifender Funktionsnachweis\n\nStand: " +
      summary.at +
      "\n\n" +
      checks.length +
      " Prüfgruppen bestanden. Ausgeführt mit Node " +
      process.version +
      " ohne Website-Server. Die echten Website-Speicher-/Übergabefunktionen laufen gegen sämtliche PGlite-Migrationen; tatsächliche Panel-Routen laufen über `createApplication.fetch` gegen SQLite im Speicher. Nur der Transport zur Panel-Anwendung und der Resend-Anbieter sind im Prozess abgefangen. Keine externe Anfrage und keine echte E-Mail.\n\n" +
      checks.map((x, i) => i + 1 + ". " + x).join("\n") +
      "\n\nErgebnis: " +
      summary.websiteBookings +
      " Website-Anfragen, " +
      summary.finalCounts.orders +
      " Panel-Anfragen, " +
      summary.finalCounts.customers +
      " Kunden; Website-Kundenfotos " +
      summary.websitePhotos +
      ", privates Panel-Foto " +
      summary.panelPhotos +
      ".\n\n## Grenzen\n\n" +
      summary.limits.map((x) => "- " + x).join("\n") +
      "\n\nReproduzierbar mit `node --experimental-strip-types scripts/test-website-panel-journey.mjs`. Die Repositories müssen nebeneinander liegen; alternativ `WHITE_GLOSS_WEBSITE_DIR` setzen. Node.js 24 und zuvor `npm ci --ignore-scripts` in beiden Repositories verwenden. Standardmäßig werden die Nachweise in einem neuen temporären Verzeichnis gespeichert; `WHITE_GLOSS_JOURNEY_OUTPUT_DIR` wählt einen anderen Ausgabeordner. Detaillierte HTTP-Status ohne Zugangstokens stehen in `cross-repo-results.json`.\n",
  );
  console.log(
    "RESULT " +
      checks.length +
      " checks passed; no server, no external provider calls.",
  );
  console.log("ARTIFACTS " + outputDir);
} catch {
  console.error(
    "FAIL after " +
      checks.length +
      " completed check groups. Access data intentionally omitted.",
  );
  throw Error(
    "Repositoryübergreifender Test fehlgeschlagen; keine Zugangsdaten protokolliert.",
  );
} finally {
  await chatNotificationsSettled();
  globalThis.fetch = previousFetch;
  if (previousHub === undefined) delete process.env.HUB_SYNC_TOKEN;
  else process.env.HUB_SYNC_TOKEN = previousHub;
  if (previousBackend === undefined) delete process.env.BOOKING_OPERATIONS;
  else process.env.BOOKING_OPERATIONS = previousBackend;
  await pg.close();
  env.DB.close();
}
