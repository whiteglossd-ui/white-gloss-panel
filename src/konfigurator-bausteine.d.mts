import type { PriceModelV10 } from "./price-engine-v10.mjs";

export type BereichKey = "innen" | "aussen" | "lack" | "schutz" | "extra" | "reparatur" | "partner";
export type ZielKey = "alltag" | "wie_neu" | "lackglanz" | "schutz" | "leasing" | "verkauf";
export type PaketKey = "classic" | "signature" | "ceramic" | "leasing";
/** Trifft, wenn das Ziel passt (leer = jedes) und mindestens eine Angabe passt (leer = egal). Karte: „Empfohlen, weil {weil}.“ */
export type BausteinEmpfehlung = { ziele: ZielKey[]; zustand: string[]; weil: string };
export type BausteinFoto = { src: string; alt: string; width: number; height: number };
export type Baustein = {
  id: string;
  label: string;
  bereich: BereichKey;
  preisArt: "eigen" | "rest" | "extra" | "inklusive" | "partner";
  /** Nur bei preisArt „eigen“. Den Preis für die Karte liefert immer kartenPreis(). */
  preisEur: number | null;
  /** Paket (rest) oder Extra im Preismodell (extra). */
  preisQuelle: string | null;
  faktor: boolean;
  ab: boolean;
  richtwert: boolean;
  zustand: "innen" | "aussen" | "lack" | null;
  grundlage: boolean;
  braucht: string[];
  enthaltenIn: string[];
  ausschluss: string[];
  gruppe: string | null;
  /** Nur bei diesem Sitzbezug wählbar, zum Beispiel ["leder"]. Leer = immer. */
  nurMaterial?: ("stoff" | "leder" | "alcantara")[];
  regelPaket: PaketKey | null;
  pakete: PaketKey[];
  /** Regeln des Ratgebers, siehe empfehle(). */
  empfehlungen: BausteinEmpfehlung[];
  status: "bestaetigt" | "vorschlag";
  text: string;
  tipp: string;
  details: string[];
  foto: BausteinFoto | null;
};
export type BausteinEingabe = {
  fahrzeug: string;
  innen?: string;
  sitze?: string;
  aussen?: string;
  felgen?: string;
  lack?: string;
  tierhaare?: string;
  geruch?: string;
  dachhimmel?: string;
  material?: string;
  bausteine: readonly string[];
};
type Zeile = { label: string; eur: number; stufe: string | null; inklusive: boolean; imHoechstbetrag: boolean; richtwert: boolean; ab: boolean };
export type BausteinErgebnis = {
  status: "price" | "inspection" | "leer";
  totalEur: number | null;
  rawCents: number | null;
  grundpreis: { eur: number | null; zeilen: ({ key: string } & Zeile)[] };
  bausteine: ({ id: string } & Zeile)[];
  /** grundpreis.eur + Summe bausteine + rundungEur = totalEur */
  rundungEur: number;
  richtwert: boolean;
  ab: boolean;
  hoechstbetrag: boolean;
  /** Reparaturen: gewählt, nie in der Summe. */
  pruefung: { id: string; label: string; eur: number }[];
  /** In der Summe, aber erst am Auto festgelegt. */
  offen: { id: string; label: string }[];
  partner: { id: string; label: string }[];
  /** Nur interner Preisabgleich, nie anzeigen. */
  paketKey: PaketKey | null;
  nurInnen: boolean;
  hinweise: string[];
};
export const BEREICHE: readonly { key: BereichKey; titel: string }[];
export const ZIELE: readonly { key: ZielKey; titel: string }[];
export const ANGABEN: Readonly<Record<"innen" | "sitze" | "material" | "tierhaare" | "geruch" | "dachhimmel" | "aussen" | "felgen" | "lack" | "versiegelung" | "leasing" | "sitzart", readonly string[]>>;
export const PFLICHT: readonly string[];
/** Nur interner Preisabgleich, im Ratgeber nicht anzeigen. */
export const PAKETE: readonly PaketKey[];
export const PREISARTEN: readonly Baustein["preisArt"][];
export const STATUS: readonly Baustein["status"][];
export const TEXT_LAENGEN: Readonly<{ label: number[]; text: number[]; tipp: number[]; detail: number[]; detailZeilen: number; weil: number[]; empfehlungen: number }>;
export const HINWEISE: Readonly<Record<"pruefung" | "richtwert" | "hoechstbetrag" | "ab" | "reparatur" | "partner", string>>;
export const BAUSTEINE: readonly Baustein[];
export const VOREINSTELLUNGEN: Readonly<Record<PaketKey, readonly string[]>>;
export function bausteinPreise(model?: PriceModelV10, liste?: readonly Baustein[]): Map<string, { eur: number; faktor: boolean; ab: boolean; richtwert: boolean }>;
export function pruefeBausteine(liste: unknown, model?: PriceModelV10): readonly Baustein[];
/** Passt der Baustein zum Sitzbezug? Sonst Karte gesperrt mit Begründung zeigen. */
export function passtZumMaterial(item: Baustein, material?: string | null): boolean;
export function ergaenze(auswahl: readonly string[], aenderung?: { dazu?: string; ohne?: string; material?: string | null }, liste?: readonly Baustein[]): string[];
export function voreinstellung(paket: PaketKey, auswahl?: readonly string[], model?: PriceModelV10, liste?: readonly Baustein[]): string[];
export function empfehle(angaben: { ziele: readonly ZielKey[]; zustand?: Partial<Record<Exclude<keyof typeof ANGABEN, "sitzart">, string | null>> }, liste?: readonly Baustein[]): { id: string; weil: string }[];
export function rechne(eingabe: BausteinEingabe, model?: PriceModelV10, liste?: readonly Baustein[]): BausteinErgebnis;
export function kartenPreis(id: string, auto: { fahrzeug: string; stufe?: string | null; sitze?: string | null }, model?: PriceModelV10, liste?: readonly Baustein[]): { eur: number; ab: boolean; richtwert: boolean } | null;
export function paketAbweichungen(model?: PriceModelV10, liste?: readonly Baustein[]): { paket: PaketKey; label: string; paketEur: number; summeEur: number }[];
