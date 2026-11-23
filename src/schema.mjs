export const SCHEMA=[
`CREATE TABLE IF NOT EXISTS service_prices(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,prices TEXT NOT NULL,updated_at TEXT)`,
`INSERT OR IGNORE INTO service_prices VALUES(1,0,'{}',NULL)`,
`CREATE TABLE IF NOT EXISTS service_price_history(version INTEGER PRIMARY KEY,prices TEXT NOT NULL,updated_at TEXT NOT NULL)`,
`CREATE TRIGGER IF NOT EXISTS service_price_audit AFTER UPDATE ON service_prices BEGIN INSERT INTO service_price_history VALUES(NEW.version,NEW.prices,NEW.updated_at); END`,
`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)`,
`CREATE TABLE IF NOT EXISTS sequences(name TEXT PRIMARY KEY,value INTEGER NOT NULL)`,
`INSERT OR IGNORE INTO sequences VALUES('WG',0)`,
`CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,wg TEXT UNIQUE NOT NULL,website_id TEXT UNIQUE,version INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,synthetic INTEGER NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT,version INTEGER,at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,UNIQUE(order_id,version))`,
`CREATE TRIGGER IF NOT EXISTS order_insert_audit AFTER INSERT ON orders BEGIN INSERT INTO audit(order_id,version,at,actor,action,status) VALUES(NEW.id,NEW.version,NEW.updated_at,NEW.actor,NEW.action,NEW.status); END`,
`CREATE TRIGGER IF NOT EXISTS order_update_audit AFTER UPDATE ON orders BEGIN INSERT INTO audit(order_id,version,at,actor,action,status) VALUES(NEW.id,NEW.version,NEW.updated_at,NEW.actor,NEW.action,NEW.status); END`,
`CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL,mime TEXT NOT NULL,hash TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT NOT NULL)`,
`CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,provider_id TEXT,detail TEXT,UNIQUE(order_id,kind))`,
`CREATE TRIGGER IF NOT EXISTS no_order_trash_during_provider_work BEFORE UPDATE ON orders WHEN json_extract(NEW.data,'$.trash.deletedAt') IS NOT NULL AND json_extract(OLD.data,'$.trash.deletedAt') IS NULL AND EXISTS(SELECT 1 FROM jobs WHERE order_id=OLD.id AND state IN ('pending','unknown','draft')) BEGIN SELECT RAISE(ABORT,'Eine Anbieteraktion ist noch nicht bestätigt. Bitte zuerst lesend abgleichen und danach löschen.'); END`,
`CREATE TABLE IF NOT EXISTS appointments(order_id TEXT PRIMARY KEY,start TEXT NOT NULL,end TEXT NOT NULL)`,
`CREATE TRIGGER IF NOT EXISTS no_overlap_insert BEFORE INSERT ON appointments WHEN EXISTS(SELECT 1 FROM appointments WHERE start<NEW.end AND end>NEW.start AND order_id!=NEW.order_id) BEGIN SELECT RAISE(ABORT,'Terminüberschneidung'); END`,
`CREATE TRIGGER IF NOT EXISTS no_overlap_update BEFORE UPDATE ON appointments WHEN EXISTS(SELECT 1 FROM appointments WHERE start<NEW.end AND end>NEW.start AND order_id!=NEW.order_id) BEGIN SELECT RAISE(ABORT,'Terminüberschneidung'); END`,
`CREATE TABLE IF NOT EXISTS offer_tokens(hash TEXT PRIMARY KEY,order_id TEXT NOT NULL,expires_at TEXT NOT NULL,revoked INTEGER NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS protocol_drafts(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,hash TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS signature_bindings(asset_id TEXT PRIMARY KEY,draft_id TEXT NOT NULL,snapshot_hash TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY,data TEXT NOT NULL,search TEXT NOT NULL,synthetic INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS vehicles(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL,data TEXT NOT NULL,search TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS customer_orders(order_id TEXT PRIMARY KEY,customer_id TEXT NOT NULL,vehicle_id TEXT)`
 ,`CREATE TABLE IF NOT EXISTS document_requests(hash TEXT PRIMARY KEY,order_id TEXT NOT NULL,kind TEXT NOT NULL,expires_at TEXT NOT NULL,revoked INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)`
 // Kunden, Fahrzeuge und Aufträge werden nie gelöscht; Änderungen bleiben im Verlauf.
 ,`CREATE TRIGGER IF NOT EXISTS no_customer_delete BEFORE DELETE ON customers BEGIN SELECT RAISE(ABORT,'Kunden werden nicht gelöscht'); END`
 ,`CREATE TRIGGER IF NOT EXISTS no_vehicle_delete BEFORE DELETE ON vehicles BEGIN SELECT RAISE(ABORT,'Fahrzeuge werden nicht gelöscht'); END`
 ,`CREATE TRIGGER IF NOT EXISTS no_order_delete BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT,'Aufträge werden nicht gelöscht'); END`
 ,`CREATE TABLE IF NOT EXISTS website_inbox(website_id TEXT PRIMARY KEY,source TEXT NOT NULL,validation TEXT NOT NULL,errors TEXT NOT NULL,first_seen_at TEXT NOT NULL,last_checked_at TEXT NOT NULL,order_id TEXT)`
 ,`CREATE INDEX IF NOT EXISTS website_inbox_checked ON website_inbox(last_checked_at DESC)`
 ,`CREATE TABLE IF NOT EXISTS website_import_runs(id TEXT PRIMARY KEY,mode TEXT NOT NULL,checked_count INTEGER NOT NULL,created_count INTEGER NOT NULL,updated_count INTEGER NOT NULL,skipped_count INTEGER NOT NULL,rejected_count INTEGER NOT NULL,baseline_initialized INTEGER NOT NULL,checked_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_version_guard(id INTEGER PRIMARY KEY CHECK(id=1),ok INTEGER NOT NULL CHECK(ok=1))`
 ,`CREATE TABLE IF NOT EXISTS website_catalog_meta(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL)`
 ,`INSERT OR IGNORE INTO website_catalog_meta VALUES(1,0)`
 ,`CREATE TABLE IF NOT EXISTS website_catalog_preparation(id INTEGER PRIMARY KEY CHECK(id=1),pending INTEGER NOT NULL DEFAULT 0 CHECK(pending IN (0,1)))`
 ,`INSERT OR IGNORE INTO website_catalog_preparation(id,pending) VALUES(1,0)`
 ,`CREATE TABLE IF NOT EXISTS website_services(id TEXT PRIMARY KEY,catalog_id TEXT UNIQUE,slug TEXT NOT NULL,version INTEGER NOT NULL,status TEXT NOT NULL,sort_order INTEGER NOT NULL,draft TEXT NOT NULL,published TEXT,updated_at TEXT NOT NULL,published_at TEXT)`
 ,`CREATE UNIQUE INDEX IF NOT EXISTS website_services_slug ON website_services(slug) WHERE status!='deleted'`
 ,`CREATE TABLE IF NOT EXISTS website_service_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT,service_id TEXT NOT NULL,version INTEGER NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_pages(id TEXT PRIMARY KEY,service_id TEXT,slug TEXT NOT NULL,version INTEGER NOT NULL,status TEXT NOT NULL,draft TEXT NOT NULL,published TEXT,updated_at TEXT NOT NULL,published_at TEXT)`
 ,`CREATE UNIQUE INDEX IF NOT EXISTS website_pages_slug ON website_pages(slug) WHERE status!='deleted'`
 ,`CREATE TABLE IF NOT EXISTS website_page_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT,page_id TEXT NOT NULL,version INTEGER NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_settings(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,draft TEXT NOT NULL,published TEXT,updated_at TEXT NOT NULL,published_at TEXT)`
 ,`CREATE TABLE IF NOT EXISTS website_settings_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT,version INTEGER NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_redirects(source TEXT PRIMARY KEY,target TEXT NOT NULL,created_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_publish_log(id INTEGER PRIMARY KEY AUTOINCREMENT,revision INTEGER NOT NULL,snapshot_hash TEXT NOT NULL,pushed INTEGER NOT NULL,detail TEXT NOT NULL,created_at TEXT NOT NULL)`
 ,`CREATE TABLE IF NOT EXISTS website_publications(revision INTEGER PRIMARY KEY CHECK(revision>0),request_id TEXT NOT NULL UNIQUE,payload TEXT NOT NULL,snapshot_hash TEXT,published_at TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','failed','delivered')),active INTEGER NOT NULL DEFAULT 0 CHECK(active=0),detail TEXT NOT NULL,attempted_at TEXT,lease_token TEXT,lease_until INTEGER)`
 ,`CREATE TRIGGER IF NOT EXISTS website_publication_payload_immutable BEFORE UPDATE OF revision,request_id,payload,published_at ON website_publications WHEN NEW.revision IS NOT OLD.revision OR NEW.request_id IS NOT OLD.request_id OR NEW.payload IS NOT OLD.payload OR NEW.published_at IS NOT OLD.published_at BEGIN SELECT RAISE(ABORT,'Eine vorbereitete Website-Fassung ist unveränderlich.'); END`
 ,`CREATE TRIGGER IF NOT EXISTS website_publication_hash_immutable BEFORE UPDATE OF snapshot_hash ON website_publications WHEN OLD.snapshot_hash IS NOT NULL AND NEW.snapshot_hash IS NOT OLD.snapshot_hash BEGIN SELECT RAISE(ABORT,'Der Inhaltsschlüssel einer Website-Fassung ist unveränderlich.'); END`
];
