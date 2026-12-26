// claude -p starten (Muster wie die Telegram-Zentrale, aber unabhängig davon)
import { spawn as echtesSpawn } from 'node:child_process';

export const TIMEOUT_MS = 15 * 60 * 1000;
const LESEN = 'Read,Grep,Glob';
const GESPERRT = 'Bash,Write,Edit,MultiEdit,NotebookEdit,WebFetch';

// werkzeuge: eingebaute Werkzeuge (--tools); '' = keine (reine Textläufe wie Konspekt/Sandbox-Aufgaben)
export function claudeArgumente({ text, sessionId, modell = 'sonnet', aufwand = 'medium', obsidianOrdner, systemPrompt, erlaubt, verboten, werkzeuge = LESEN }) {
  const args = [
    '-p',
    // Keine CLAUDE.md/Hooks/MCP/Skills/Memory der Umgebung laden (der Assistent darf nichts von der Host-Umgebung wissen)
    '--safe-mode', '--strict-mcp-config', '--disable-slash-commands',
    '--tools', werkzeuge,
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--model', modell,
    '--effort', aufwand,
    '--allowedTools', erlaubt?.length ? erlaubt.join(',') : LESEN,
    '--disallowedTools', verboten?.length ? `${GESPERRT},${verboten.join(',')}` : GESPERRT,
  ];
  if (obsidianOrdner) args.push('--add-dir', obsidianOrdner);
  if (systemPrompt) args.push('--append-system-prompt', systemPrompt);
  if (sessionId) args.push('--resume', sessionId);
  // Text zuletzt hinter `--`: eine Nachricht, die mit "-" beginnt, wird nie als Option gelesen
  args.push('--', text);
  return args;
}

// opts: claudeBin, cwd, zeitzone (IANA-Name für TZ des Laufs, ohne Angabe UTC), spawnFn (Tests), timeoutMs (Tests) + Felder von claudeArgumente
export function starteLauf(opts, onTextDelta = () => {}) {
  const { claudeBin = 'claude', cwd, zeitzone = 'UTC', spawnFn = echtesSpawn, timeoutMs = TIMEOUT_MS, killNachMs = 5000 } = opts;
  const args = claudeArgumente(opts);
  const env = { ...process.env, TZ: zeitzone };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN']) delete env[k];

  return new Promise((fertig) => {
    let kind;
    try {
      kind = spawnFn(claudeBin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return fertig({ text: '', sessionId: null, fehler: `start: ${e.message}` });
    }
    let puffer = '', err = '', json = null, zeitUeberschritten = false, erledigt = false;

    const ereignis = (ev) => {
      if (ev.type === 'result') { json = ev; return; }
      if (ev.type === 'stream_event') {
        const e = ev.event;
        if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
          try { onTextDelta(e.delta.text); } catch { /* Anzeige-Fehler ignorieren */ }
        }
      }
    };
    const zeile = (z) => {
      if (!z.trim()) return;
      try { ereignis(JSON.parse(z)); } catch { /* keine JSON-Zeile */ }
    };

    kind.stdout.setEncoding?.('utf8');
    kind.stderr.setEncoding?.('utf8');
    kind.stdout.on('data', (d) => {
      puffer += d;
      const zeilen = puffer.split('\n');
      puffer = zeilen.pop();
      zeilen.forEach(zeile);
    });
    kind.stderr.on('data', (d) => { err += d; });

    let hartTimer = null;
    const timer = setTimeout(() => {
      zeitUeberschritten = true;
      kind.kill('SIGTERM');
      hartTimer = setTimeout(() => kind.kill('SIGKILL'), killNachMs); // falls SIGTERM ignoriert wird
      hartTimer.unref?.();
    }, timeoutMs);

    const ende = (code) => {
      if (erledigt) return;
      erledigt = true;
      clearTimeout(timer);
      clearTimeout(hartTimer);
      zeile(puffer);
      const sessionId = json?.session_id ?? null;
      if (zeitUeberschritten) return fertig({ text: '', sessionId, fehler: 'timeout' });
      if (!json || json.is_error || code !== 0 || typeof json.result !== 'string' || !json.result) {
        const grund = (json?.is_error && typeof json.result === 'string' && json.result) || err.trim().slice(-500) || (code === 0 ? 'leere Antwort' : `Exit ${code}`);
        return fertig({ text: '', sessionId, fehler: grund });
      }
      fertig({ text: json.result, sessionId, fehler: null });
    };
    kind.on('close', ende);
    kind.on('error', (e) => { err += e.message; ende(-1); });
  });
}
