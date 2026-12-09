/**
 * QPad als probe-App (probe, Modul Unterricht und Prüfungen) – Protokoll „probe-app“, siehe PathFinder docs/PROBE-APPS.md.
 *
 * probe öffnet QPad mit ?probeapp=1 in einem Rahmen (links die App, rechts der Lernpfad bzw. die Prüfung) und spricht per postMessage:
 *   QPad → probe  ready (bis „load“ kommt) · state {state, summary} · event {name} · solved {task} · checked {req, ok, score, note}
 *   probe → QPad  load {state, readonly, exam} · task {id, title, vorlage, pruefung} · flush {req} · check {req, task}
 *
 * Hier gibt es keine Projektliste, keine Lernpfade und keinen Speicher im Browser: probe hält den Stand.
 * Stand (klein, ≤ 200 kB): Datenbank-Vorlage (Name bzw. Prüfwert einer mitgeschickten Datei), Skripte, die ausgeführten
 * Datenänderungen (werden beim Laden auf die Vorlage wiederholt) und die zuletzt ausgeführte Abfrage mit Prüfwerten ihres Ergebnisses.
 *
 * Vorlage einer App-Aufgabe:  erste Zeile „Datenbank: pausenkiosk“ (Vorlage aus QPad), danach SQL für den Editor –
 *                              oder eine Datenbankdatei (.sqlite / SQL-Dump als data:-URL).
 * Prüfung (Bedingungen mit „ && “ verbunden, Teilpunkte = Anteil erfüllter Bedingungen):
 *   SELECT …                 die zuletzt ausgeführte Abfrage liefert dasselbe Ergebnis (Spaltennamen egal; Reihenfolge nur mit ORDER BY)
 *   daten: SELECT …          liefert auf der Datenbank der Schüler mindestens einen Datensatz (für INSERT, UPDATE, DELETE, CREATE)
 *   daten: SELECT … => Wert  der erste Wert des Ergebnisses ist gleich (z. B. daten: SELECT count(*) FROM Kauf => 193)
 *   muss: WORT               die zuletzt ausgeführte Anweisung enthält das Wort (z. B. muss: JOIN)
 */
import type { QueryResult } from "./db.js";
import { openFile } from "./importers.js";
import { newProject } from "./project.js";

type DbRef = { file?: string, key?: string, name: string };
type Last = { sql: string, names: string[], n: number, rows: any[][], ho: string, hu: string, hc: string, cols: number };
type PState = { v: 1, db: DbRef | null, scripts: { name: string, text: string }[], active: number, mods: string[][], last: Last | null, stmt: string, runs: number, ok: number, full?: boolean };
type Task = { id: string, title: string, pruefung: string };

const DEFAULT_DB: DbRef = { file: "pausenkiosk.sqLite", name: "Pausenkiosk" };
const MAX_STATE = 190000, ROWS = 30;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const oneLine = (s: string) => String(s || "").replace(/\s*\n\s*/g, " ").replace(/\s\s+/g, " ").trim();

/** kurzer Prüfwert (cyrb53) */
function hash(s: string): string {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/** Zellwert vergleichbar machen (wie die SQL-Aufgaben im QPad-Lernpfad): Zahlen gerundet, Text getrimmt */
function cell(v: any): any {
    if (v == null) return null;
    if (v instanceof Uint8Array) return "[bin]";
    if (typeof v == "number") return Math.round(v * 1e6) / 1e6;
    const s = String(v).trim(), n = Number(s);
    return s !== "" && !isNaN(n) ? Math.round(n * 1e6) / 1e6 : s;
}
/** Prüfwerte eines Ergebnisses: geordnet, ungeordnet und unabhängig von der Spaltenreihenfolge */
function digest(r: QueryResult | null) {
    const vals = r?.values ?? [], keys = vals.map(x => JSON.stringify(x.map(cell)));
    const keysC = vals.map(x => JSON.stringify(x.map(c => JSON.stringify(cell(c))).sort()));
    return { cols: (r?.columns ?? []).length, n: vals.length, ho: hash(keys.join("\n")), hu: hash([...keys].sort().join("\n")), hc: hash([...keysC].sort().join("\n")) };
}
/** SQL ohne Kommentare und Zeichenketten (für Schlüsselwörter) */
const bare = (sql: string) => String(sql || "").replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/'(?:[^']|'')*'/g, "''").replace(/"[^"]*"/g, '""').toLowerCase();
const isQuery = (sql: string) => /^\s*(select|with)\b/i.test(bare(sql).trim());

function b64bytes(dataUrl: string): Uint8Array {
    const b = atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
}

export class ProbeBridge {
    private origin = "";
    private readonly = false;
    private exam = false;
    private loadedOnce = false;
    private task: Task | null = null;
    private st: PState = ProbeBridge.fresh();
    private loading: Promise<any> = Promise.resolve();
    private timer: any = null;
    private readyTimer: any = null;
    /** mitgeschickte Datenbankdateien (data:-URL) je Prüfwert – liegen nur im Arbeitsspeicher */
    private dataDbs = new Map<string, string>();
    /** die Datenbank des Stands ist (noch) nicht geladen (Datei kommt erst mit der Aufgabe) */
    private dbMissing = false;
    private batch: string[] = [];

    constructor(private app: any) { }

    static wanted(): boolean {
        try { return new URLSearchParams(location.search).has("probeapp") && window.parent !== window; } catch (e) { return false; }
    }
    static fresh(): PState {
        return { v: 1, db: { ...DEFAULT_DB }, scripts: [{ name: "Skript 1", text: "" }], active: 0, mods: [], last: null, stmt: "", runs: 0, ok: 0 };
    }

    async start() {
        document.documentElement.dataset.probeapp = "1";
        window.addEventListener("message", ev => this.onMessage(ev));
        await this.applyState(null);
        const ready = () => { try { window.parent.postMessage({ type: "probe-app", action: "ready", v: 3, app: "qpad" }, "*"); } catch (e) { } };
        ready();
        this.readyTimer = setInterval(() => { if (this.loadedOnce) clearInterval(this.readyTimer); else ready(); }, 800);
    }

    // ------------------------------------------------------------------ Meldungen

    private post(m: any) {
        if (!this.origin) return;
        try { window.parent.postMessage({ type: "probe-app", ...m }, this.origin); } catch (e) { }
    }

    private onMessage(ev: MessageEvent) {
        if (ev.source !== window.parent) return;
        const d = ev.data;
        if (!d || d.type !== "probe-app") return;
        if (this.origin && ev.origin !== this.origin) return;
        if (d.action == "load") {
            this.origin = ev.origin;
            this.loadedOnce = true;
            clearInterval(this.readyTimer);
            this.readonly = !!d.readonly;
            this.exam = !!d.exam;
            this.task = null;
            const s = d.state;
            this.loading = this.loading.then(() => this.applyState(s)).catch(e => console.warn(e));
        } else if (d.action == "task") {
            const t = d.task || {};
            this.loading = this.loading.then(() => this.openTask(t)).catch(e => console.warn(e));
        } else if (d.action == "loesung") { // Lösungsansicht der Lehrkraft (probe v4): nichts speichern
            const t = d.task || {};
            this.loading = this.loading.then(async () => { const r = await this.showLoesung(t); this.post({ action: "loesung-ok", task: String(t.id ?? ""), ...r }); }).catch(e => { console.warn(e); this.post({ action: "loesung-ok", task: String(t.id ?? ""), ok: false, note: String(e?.message ?? e).slice(0, 120) }); });
        } else if (d.action == "flush") {
            const req = String(d.req ?? "");
            this.loading.then(() => this.sendState(req));
        } else if (d.action == "check") {
            const req = String(d.req ?? ""), t = d.task || {};
            this.loading.then(async () => {
                await this.ensureDb(String(t.vorlage ?? ""));
                const r = await this.evaluate(String(t.pruefung ?? ""));
                this.post({ action: "checked", req, ok: r.ok, score: r.score, note: r.note });
            });
        }
    }

    // ------------------------------------------------------------------ Stand

    private norm(s: any): PState {
        const f = ProbeBridge.fresh();
        if (!s || typeof s != "object" || s.v != 1) return f;
        const str = (x: any, n: number) => String(x ?? "").slice(0, n);
        const db = s.db && typeof s.db == "object" ? { ...(s.db.file ? { file: str(s.db.file, 80) } : {}), ...(s.db.key ? { key: str(s.db.key, 20) } : {}), name: str(s.db.name, 80) } : null;
        const scripts = Array.isArray(s.scripts) && s.scripts.length ? s.scripts.slice(0, 20).map((x: any, i: number) => ({ name: str(x?.name, 40) || "Skript " + (i + 1), text: str(x?.text, 60000) })) : f.scripts;
        return {
            v: 1, db, scripts, active: Math.max(0, Math.min(scripts.length - 1, +s.active || 0)),
            mods: Array.isArray(s.mods) ? s.mods.filter(Array.isArray).map((b: any[]) => b.map(x => String(x))) : [],
            last: s.last && typeof s.last == "object" ? s.last : null, stmt: str(s.stmt, 4000), runs: +s.runs || 0, ok: +s.ok || 0, ...(s.full ? { full: true } : {})
        };
    }

    /** Stand übernehmen: Vorlage öffnen, Datenänderungen wiederholen, Skripte und letztes Ergebnis zeigen */
    private async applyState(raw: any) {
        const st = this.norm(raw);
        this.st = st;
        const p = newProject("QPad");
        p.scripts = st.scripts.map(s => ({ ...s }));
        p.activeScript = st.active;
        const bytes = await this.dbBytes(st.db);
        this.dbMissing = !!st.db?.key && !bytes;
        p.template = bytes ? bytes.slice() : null;
        p.database = bytes;
        p.templateName = st.db?.name || "leere Datenbank";
        await this.app.setProject(p);
        await this.replay();
        this.app.editor.setLocked(this.readonly);
        this.showLast();
        if (this.dbMissing && !this.readonly) this.app.toast("Öffne die Aufgabe im Lernpfad noch einmal (▶ In der App öffnen) – dann wird ihre Datenbank geladen.", 6000);
    }

    /** Datenänderungen des Stands auf die frisch geöffnete Vorlage anwenden */
    private async replay() {
        const a = this.app;
        if (!this.st.mods.length || this.dbMissing) return;
        for (const b of this.st.mods) for (const sql of b) { try { await a.db.exec(sql); } catch (e) { } }
        await a.db.refreshStructure();
        a.renderSchema();
        a.editor.compileNow();
        await a.flushDatabase();
    }

    private showLast() {
        const L = this.st.last, a = this.app;
        if (!L) { a.clearResults(); return; }
        const block: HTMLElement = a.renderResult(L.sql, L.cols ? { columns: L.names, values: L.rows } : null, null);
        if (L.n > L.rows.length) block.insertAdjacentHTML("beforeend", `<div class="probe-note">gespeichert: die ersten ${L.rows.length} von ${L.n} Zeilen – führe die Abfrage erneut aus, um alle zu sehen</div>`);
        a.showResults([block], [], 0);
        const t = $("#results .result-time"); if (t) t.textContent = "zuletzt ausgeführte Abfrage";
    }

    /** Datenbank zu einer Vorlage (Name aus QPad oder mitgeschickte Datei) */
    private async dbBytes(ref: DbRef | null): Promise<Uint8Array | null> {
        if (!ref) return null;
        try {
            if (ref.file) {
                const r = await fetch("vorlagen/" + encodeURIComponent(ref.file));
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return new Uint8Array(await r.arrayBuffer());
            }
            if (ref.key) {
                const data = this.dataDbs.get(ref.key);
                if (!data) return null;
                const raw = b64bytes(data), name = /^data:[^;,]*sql(?!ite)/i.test(data) ? "vorlage.sql" : "vorlage.sqlite";
                const o = await openFile(raw, name, this.app.db, () => { });
                return o.kind == "database" ? o.data : null;
            }
        } catch (e: any) {
            this.app.toast(`Die Datenbank „${ref.name}“ ließ sich nicht laden (${e?.message ?? e}).`, 6000);
        }
        return null;
    }

    /** Vorlage einer App-Aufgabe lesen → Datenbank und SQL für den Editor */
    private async parseVorlage(v: string): Promise<{ db: DbRef | null, sql: string }> {
        v = String(v || "").replace(/\r\n?/g, "\n").trim();
        if (!v) return { db: null, sql: "" };
        if (/^data:/i.test(v)) { const key = hash(v); this.dataDbs.set(key, v); return { db: { key, name: "Datenbank der Aufgabe" }, sql: "" }; }
        const lines = v.split("\n");
        const i = lines.findIndex(l => l.trim() != "");
        const m = lines[i]?.match(/^\s*(?:--\s*)?(?:datenbank|vorlage|db)\s*:\s*(.+?)\s*;?\s*$/i);
        if (!m) return { db: null, sql: v };
        const sql = lines.slice(i + 1).join("\n").trim(), name = m[1].trim();
        if (/^(leer|keine|ohne)$/i.test(name)) return { db: { name: "leere Datenbank" }, sql };
        await this.app.ensureTemplates();
        const k = (s: string) => String(s || "").toLowerCase().replace(/\.(sqlite3?|db)$/i, "");
        const t = (this.app.templates as { name: string, file: string }[]).find(x => k(x.file) == k(name) || k(x.name) == k(name));
        if (!t) { this.app.toast(`Die Datenbank „${name}“ gibt es in QPad nicht – es bleibt die bisherige.`, 6000); return { db: null, sql }; }
        return { db: { file: t.file, name: t.name }, sql };
    }

    private sameDb(a: DbRef | null, b: DbRef | null) {
        if (!a || !b) return !a && !b;
        return (a.file || "") == (b.file || "") && (a.key || "") == (b.key || "") && (a.file || a.key ? true : a.name == b.name);
    }

    /** andere Datenbank öffnen (Datenänderungen gelten dann nicht mehr) */
    private async useDb(ref: DbRef) {
        const a = this.app, bytes = await this.dbBytes(ref);
        this.st.db = ref;
        this.st.mods = [];
        delete this.st.full;
        this.dbMissing = !!ref.key && !bytes;
        a.dbUndo = [];
        await a.db.open(bytes);
        a.project.template = bytes ? bytes.slice() : null;
        a.project.templateName = ref.name;
        await a.flushDatabase();
        a.renderSchema();
        a.editor.compileNow();
        a.updateUndoButtons();
    }

    /** vor einer Prüfung bei der Lehrkraft: fehlt die Datenbank des Stands (mitgeschickte Datei), jetzt aus der Vorlage laden */
    private async ensureDb(vorlage: string) {
        if (!this.dbMissing || !/^data:/i.test(vorlage.trim())) return;
        const v = await this.parseVorlage(vorlage);
        if (!v.db?.key || v.db.key != this.st.db?.key) return;
        const bytes = await this.dbBytes(v.db);
        if (!bytes) return;
        this.dbMissing = false;
        await this.app.db.open(bytes);
        this.app.project.template = bytes.slice();
        await this.replay();
    }

    // ------------------------------------------------------------------ Aufgabe öffnen

    private scriptName(title: string) {
        return oneLine(title).replace(/[<>]/g, "").slice(0, 32) || "Aufgabe";
    }

    private async openTask(t: any) {
        if (this.readonly) return;
        const a = this.app;
        this.task = { id: String(t.id ?? ""), title: String(t.title ?? ""), pruefung: this.exam ? "" : String(t.pruefung ?? "") };
        const v = await this.parseVorlage(String(t.vorlage ?? ""));
        if (v.db && !this.sameDb(v.db, this.st.db)) await this.useDb(v.db);
        else if (v.db?.key && this.dbMissing) await this.ensureDb(String(t.vorlage ?? ""));
        const name = this.scriptName(this.task.title), P = a.project;
        let i = P.scripts.findIndex((s: any) => s.name == name);
        if (i < 0) {
            const only = P.scripts.length == 1 && !P.scripts[0].text.trim() && /^Skript 1$/.test(P.scripts[0].name);
            if (only) { P.scripts[0] = { name, text: v.sql }; a.states[0] = null; i = 0; }
            else { P.scripts.push({ name, text: v.sql }); a.states.push(null); i = P.scripts.length - 1; }
        }
        a.switchScript(i, true);
        a.renderTabs();
        if (a.isTabs()) a.setView("code");
        if (!this.exam && this.task.title) a.toast(`Aufgabe „${this.task.title}“ geöffnet${this.task.pruefung ? " – QPad prüft dein Ergebnis." : "."}`, 3000);
        this.changed();
    }

    // ------------------------------------------------------------------ Lösungsansicht (probe v4)

    /** Musterlösung zeigen: frische Datenbank der Vorlage, Lösungs-SQL aus dem ```loesung-Block (sonst die SELECT-Abfragen der Prüfung)
     *  als Skript „Musterlösung“ ausführen, Ergebnis zeigen – schreibgeschützt, ohne den Stand zu ändern oder zu melden. */
    async showLoesung(t: any): Promise<{ ok: boolean, note: string }> {
        const a = this.app;
        let sql = String(t.loesung ?? "").replace(/\r\n?/g, "\n").trim();
        if (!sql) sql = String(t.pruefung ?? "").split(/\s*&&\s*/).map(s => s.trim()).filter(c => c && !/^(muss|daten)\s*:/i.test(c) && isQuery(c)).map(c => c.replace(/;+\s*$/, "") + ";").join("\n\n");
        if (!sql) return { ok: false, note: "kein Lösungs-SQL (Lösungsblock bzw. SELECT-Abfrage in der Prüfung)" };
        this.readonly = true; this.task = null; clearTimeout(this.timer); // ab jetzt meldet die Brücke nichts mehr
        const v = await this.parseVorlage(String(t.vorlage ?? ""));
        const bytes = v.db ? await this.dbBytes(v.db) : null;
        const p = newProject("QPad");
        p.scripts = [{ name: "Musterlösung", text: sql }];
        p.activeScript = 0;
        p.template = bytes ? bytes.slice() : null;
        p.database = bytes;
        p.templateName = v.db?.name || "leere Datenbank";
        await a.setProject(p);
        a.editor.setLocked(false);
        await a.run(true);
        a.editor.setLocked(true);
        document.documentElement.dataset.solution = "1";
        const bad = document.querySelectorAll("#results .result-block.error").length;
        return { ok: !bad, note: bad ? `${bad} Anweisung(en) der Musterlösung mit Fehler` : "Musterlösung ausgeführt" };
    }

    // ------------------------------------------------------------------ Ausführen (von App.run gemeldet)

    /** eine Anweisung wurde ausgeführt */
    executed(kind: "select" | "change" | "error", sql: string, cleaned?: string, result?: QueryResult | null, type?: string) {
        if (this.readonly) return;
        const st = this.st;
        st.runs++;
        if (kind == "error") return;
        st.ok++;
        st.stmt = oneLine(sql).slice(0, 4000);
        const b = bare(sql), ev: string[] = [];
        if (kind == "select") {
            const d = digest(result ?? null);
            st.last = { sql: String(sql).trim().slice(0, 4000), names: (result?.columns ?? []).map(c => String(c).slice(0, 60)), rows: (result?.values ?? []).slice(0, ROWS).map(r => r.map(c => c instanceof Uint8Array ? "[Binärdaten]" : typeof c == "string" ? c.slice(0, 80) : c)), ...d };
            ev.push("abfrage");
            if (/\bwhere\b/.test(b)) ev.push("where");
            if (/\border\s+by\b/.test(b)) ev.push("sortiert");
            if (/\bgroup\s+by\b/.test(b)) ev.push("gruppiert");
            if (/\b(count|sum|avg|min|max)\s*\(/.test(b)) ev.push("aggregat");
            if (/\blike\b/.test(b)) ev.push("like");
            if (/\bjoin\b/.test(b) || /\bfrom\s+[\w"]+(\s+(as\s+)?\w+)?\s*,\s*[\w"]+/.test(b)) ev.push("join");
        } else {
            if (cleaned) this.batch.push(cleaned);
            if (type == "insert") ev.push("eingefuegt");
            else if (type == "update") ev.push("geaendert");
            else if (type == "delete") ev.push("geloescht");
            else if (type == "create" && /\bcreate\s+table\b/.test(b)) ev.push("tabelle-angelegt");
        }
        if (!this.exam) for (const n of ev) this.post({ action: "event", name: n });
    }

    /** nach einem Lauf: Datenänderungen merken, Prüfung der geöffneten Aufgabe, Stand melden */
    async afterRun() {
        if (this.readonly) { this.batch = []; return; }
        if (this.batch.length) {
            if (!this.st.full) {
                this.st.mods.push(this.batch);
                if (JSON.stringify(this.st.mods).length > 150000) {
                    this.st.mods.pop(); this.st.full = true;
                    this.app.toast("Sehr viele Datenänderungen: Weitere werden nicht mehr gespeichert. Setze die Datenbank zurück (☰ → Datenbank zurücksetzen), wenn du neu anfangen willst.", 7000);
                }
            }
            this.batch = [];
        }
        const t = this.task;
        if (t?.pruefung && !this.exam) {
            const r = await this.evaluate(t.pruefung);
            if (r.ok && this.task === t) {
                this.post({ action: "solved", task: t.id });
                this.app.toast(`✓ Geschafft: „${t.title || "Aufgabe"}“ ist gelöst.`, 4000);
            }
        }
        this.changed();
    }

    /** „Datenänderung rückgängig“ bzw. „Datenbank zurücksetzen“ */
    undoMods() { if (this.readonly) return; this.st.mods.pop(); delete this.st.full; this.changed(); }
    resetMods() { if (this.readonly) return; this.st.mods = []; delete this.st.full; this.changed(); }
    /** Vorlage über das Menü geladen */
    setDb(file: string, name: string) { if (this.readonly) return; this.st.db = { file, name }; this.st.mods = []; delete this.st.full; this.dbMissing = false; this.changed(); }

    // ------------------------------------------------------------------ Prüfen

    async evaluate(pruefung: string): Promise<{ ok: boolean, score: number, note: string }> {
        const conds = String(pruefung || "").split(/\s*&&\s*/).map(s => s.trim()).filter(Boolean);
        if (!conds.length) return { ok: false, score: 0, note: "keine Prüfung angegeben" };
        if (this.dbMissing) return { ok: false, score: 0, note: "Datenbank der Aufgabe fehlt" };
        const notes: string[] = [];
        let good = 0;
        for (const c of conds) {
            const r = await this.one(c);
            if (r.ok) good++;
            notes.push((r.ok ? "✓ " : "✗ ") + r.note);
        }
        return { ok: good == conds.length, score: Math.round(good / conds.length * 1000) / 1000, note: notes.join(" · ").slice(0, 200) };
    }

    private async query(sql: string): Promise<QueryResult | null> {
        return (await this.app.db.exec(sql.trim().replace(/;+\s*$/, ""))).pop() ?? null;
    }

    private async one(c: string): Promise<{ ok: boolean, note: string }> {
        const L = this.st.last;
        const muss = c.match(/^muss\s*:\s*([\s\S]+)$/i);
        if (muss) {
            const w = oneLine(muss[1]).toLowerCase(), hay = oneLine(bare((L?.sql ?? "") + "\n" + this.st.stmt));
            return { ok: hay.includes(w), note: `„${muss[1].trim()}“ ${hay.includes(w) ? "verwendet" : "fehlt"}` };
        }
        const daten = c.match(/^daten\s*:\s*([\s\S]+)$/i);
        if (daten) {
            const k = daten[1].lastIndexOf("=>"), q = (k >= 0 ? daten[1].slice(0, k) : daten[1]).trim(), want = k >= 0 ? daten[1].slice(k + 2).trim() : null;
            if (!isQuery(q)) return { ok: false, note: "Prüfung „daten:“ braucht eine SELECT-Abfrage" };
            let r: QueryResult | null;
            try { r = await this.query(q); } catch (e) { return { ok: false, note: "Prüfabfrage fehlerhaft: " + String(e).slice(0, 80) }; }
            const n = r?.values?.length ?? 0;
            if (want == null) return { ok: n > 0, note: n > 0 ? "Daten vorhanden" : "Daten fehlen" };
            const got = n ? r!.values[0][0] : null, g = cell(got), w = cell(want.replace(/^'(.*)'$/, "$1"));
            const ok = typeof g == "string" && typeof w == "string" ? g.toLowerCase() == w.toLowerCase() : g === w;
            return { ok, note: ok ? `Wert ${want}` : `Wert ${got == null ? "–" : String(got).slice(0, 30)} statt ${want}` };
        }
        if (!isQuery(c)) return { ok: false, note: "Prüfung muss eine SELECT-Abfrage sein" };
        if (!L) return { ok: false, note: "keine Abfrage ausgeführt" };
        let r: QueryResult | null;
        try { r = await this.query(c); } catch (e) { return { ok: false, note: "Prüfabfrage fehlerhaft: " + String(e).slice(0, 80) }; }
        const want = digest(r), ordered = /\border\s+by\b/.test(bare(c));
        if (want.cols != L.cols) return { ok: false, note: `${L.cols} Spalte${L.cols == 1 ? "" : "n"} statt ${want.cols}` };
        if (want.n != L.n) return { ok: false, note: `${L.n} Zeile${L.n == 1 ? "" : "n"} statt ${want.n}` };
        if (ordered ? want.ho == L.ho : want.hu == L.hu) return { ok: true, note: `Ergebnis stimmt (${L.n} Zeile${L.n == 1 ? "" : "n"})` };
        if (ordered && want.hu == L.hu) return { ok: false, note: "richtige Zeilen, aber falsche Reihenfolge" };
        if (want.hc == L.hc) return { ok: true, note: "Ergebnis stimmt (Spalten in anderer Reihenfolge)" };
        return { ok: false, note: "Zeilenzahl stimmt, Werte nicht" };
    }

    // ------------------------------------------------------------------ Stand melden

    /** Skripte geändert bzw. etwas ausgeführt: Stand gebündelt melden */
    changed() {
        if (this.readonly || !this.origin) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.sendState(), 700);
    }

    private sendState(req = "") {
        clearTimeout(this.timer);
        const P = this.app.project;
        if (P && !this.readonly) { this.st.scripts = P.scripts.map((s: any) => ({ name: s.name, text: s.text })); this.st.active = P.activeScript; }
        let state: PState = this.st;
        if (JSON.stringify(state).length > MAX_STATE && state.last) state = { ...state, last: { ...state.last, rows: state.last.rows.slice(0, 3) } };
        const L = state.last;
        const text = `${state.ok} Anweisung${state.ok == 1 ? "" : "en"} ausgeführt${state.mods.length ? `, ${state.mods.reduce((n, b) => n + b.length, 0)} Datenänderung(en)` : ""}${L ? ` · zuletzt: ${oneLine(L.sql).slice(0, 60)}` : ""}`;
        this.post({ action: "state", state, summary: { pct: Math.min(100, state.ok * 10), text }, ...(req ? { req } : {}) });
    }
}
