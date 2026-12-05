#!/usr/bin/env node
// Legt fehlende Topics an, benennt General in die Zentrale um, schließt 👁️ Überblick
// und schreibt die thread_id jedes Topics in config/topics.json. Mehrfach ausführbar.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, ENV, APP } from "../src/telegram.mjs";

const pfad = join(APP, "config/topics.json");
const topics = JSON.parse(readFileSync(pfad, "utf8"));
const chat_id = ENV.CHAT_ID;
if (!chat_id) throw new Error("CHAT_ID fehlt in .env");

for (const [schluessel, t] of Object.entries(topics)) {
  if (t.general) {
    try {
      await api("editGeneralForumTopic", { chat_id, name: t.name });
    } catch (e) {
      if (!String(e).includes("TOPIC_NOT_MODIFIED")) throw e;
    }
    console.log(`✓ ${t.name} (General umbenannt)`);
    continue;
  }
  if (!t.thread_id) {
    const neu = await api("createForumTopic", { chat_id, name: t.name });
    t.thread_id = neu.message_thread_id;
    console.log(`+ ${t.name} angelegt (thread ${t.thread_id})`);
  } else {
    console.log(`✓ ${t.name} gibt es schon (thread ${t.thread_id})`);
  }
  if (t.modus === "nurlesen") {
    try {
      await api("closeForumTopic", { chat_id, message_thread_id: t.thread_id });
    } catch (e) {
      if (!String(e).includes("TOPIC_NOT_MODIFIED")) throw e;
    }
    console.log(`  🔒 ${t.name} geschlossen`);
  }
  writeFileSync(pfad, JSON.stringify(topics, null, 2) + "\n");
}
