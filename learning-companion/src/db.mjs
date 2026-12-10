// SQLite-Datenbank öffnen und Schema anlegen (idempotent).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS lektion_status (lektion_id TEXT PRIMARY KEY, erledigt_am TEXT);
CREATE TABLE IF NOT EXISTS xp (id INTEGER PRIMARY KEY AUTOINCREMENT, zeit TEXT NOT NULL, art TEXT NOT NULL, punkte INTEGER NOT NULL, bezug TEXT);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  art TEXT NOT NULL CHECK (art IN ('lektion','wiederholung','frei')),
  lektion_id TEXT, titel TEXT, session_id TEXT, modell TEXT, aufwand TEXT,
  erstellt TEXT NOT NULL, aktualisiert TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nachrichten (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, rolle TEXT NOT NULL, text TEXT NOT NULL, zeit TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gedaechtnis (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lektion_id TEXT,
  art TEXT NOT NULL CHECK (art IN ('tagebuch','luecke')), text TEXT NOT NULL, zeit TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS materialien (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER, lektion_id TEXT, datei TEXT NOT NULL, name TEXT, mime TEXT, zeit TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS wiederholungen (id INTEGER PRIMARY KEY AUTOINCREMENT, lektion_id TEXT NOT NULL, faellig_am TEXT NOT NULL, erledigt_am TEXT);
CREATE TABLE IF NOT EXISTS geschenke (kapitel_id TEXT PRIMARY KEY, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trophaeen (kapitel_id TEXT PRIMARY KEY, github_url TEXT, erhalten_am TEXT);
CREATE TABLE IF NOT EXISTS sandbox_aufgaben (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quelle TEXT NOT NULL CHECK (quelle IN ('katalog','assistent')),
  lektion_id TEXT, titel TEXT NOT NULL, daten_json TEXT, geloest_am TEXT);
CREATE TABLE IF NOT EXISTS konspekte (kapitel_id TEXT PRIMARY KEY, datei TEXT NOT NULL, zeit TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS einstellungen (schluessel TEXT PRIMARY KEY, wert TEXT);
`;

export function oeffneDb(datei) {
  if (datei !== ':memory:') mkdirSync(dirname(datei), { recursive: true });
  const db = new DatabaseSync(datei);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}
