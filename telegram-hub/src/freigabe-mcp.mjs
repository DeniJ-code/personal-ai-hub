#!/usr/bin/env node
// Kleiner MCP-Server (stdio) für `claude -p --permission-prompt-tool mcp__freigabe__frage`.
// Will Claude etwas tun, das eine Erlaubnis braucht, fragt dieser Server den Bot (127.0.0.1),
// der Bot zeigt dem Besitzer ✅/❌ in Telegram und wartet auf die Antwort (ohne Antwort in 15 min: Nein).
import { createInterface } from "node:readline";

const PORT = process.env.FREIGABE_PORT;
const GEHEIM = process.env.FREIGABE_GEHEIM;
const TOPIC = process.env.TG_TOPIC;

const schicke = (nachricht) => process.stdout.write(JSON.stringify(nachricht) + "\n");

async function frageBot(args) {
  try {
    const antwort = await fetch(`http://127.0.0.1:${PORT}/freigabe`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-geheim": GEHEIM },
      body: JSON.stringify({ topic: TOPIC, tool_name: args.tool_name, input: args.input }),
      signal: AbortSignal.timeout(16 * 60 * 1000),
    });
    return await antwort.json();
  } catch (e) {
    return { erlaubt: false, grund: `Freigabe nicht erreichbar (${e.message})` };
  }
}

const rl = createInterface({ input: process.stdin });
rl.on("line", async (zeile) => {
  let m;
  try { m = JSON.parse(zeile); } catch { return; }
  if (m.id === undefined) return; // Benachrichtigungen brauchen keine Antwort

  if (m.method === "initialize") {
    schicke({
      jsonrpc: "2.0", id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "freigabe", version: "1.0.0" },
      },
    });
  } else if (m.method === "tools/list") {
    schicke({
      jsonrpc: "2.0", id: m.id,
      result: {
        tools: [{
          name: "frage",
          description: "Fragt den Besitzer in Telegram, ob ein Werkzeug benutzt werden darf.",
          inputSchema: {
            type: "object",
            properties: {
              tool_name: { type: "string" },
              input: { type: "object" },
              tool_use_id: { type: "string" },
            },
            required: ["tool_name", "input"],
          },
        }],
      },
    });
  } else if (m.method === "tools/call") {
    const args = m.params?.arguments || {};
    const r = await frageBot(args);
    const entscheidung = r.erlaubt
      ? { behavior: "allow", updatedInput: args.input }
      : { behavior: "deny", message: r.grund || "Der Besitzer hat abgelehnt." };
    schicke({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: JSON.stringify(entscheidung) }] } });
  } else if (m.method === "ping") {
    schicke({ jsonrpc: "2.0", id: m.id, result: {} });
  } else {
    schicke({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unbekannt" } });
  }
});
