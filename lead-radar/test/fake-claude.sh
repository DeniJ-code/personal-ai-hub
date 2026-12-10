#!/bin/sh
# Test-Ersatz für claude: ignoriert Argumente und Eingabe (schreibt sie optional nach $FAKE_CLAUDE_ARGS / $FAKE_CLAUDE_STDIN), gibt $FAKE_CLAUDE_ANTWORT aus.
[ -n "$FAKE_CLAUDE_ARGS" ] && printf '%s\n' "$@" > "$FAKE_CLAUDE_ARGS"
if [ -n "$FAKE_CLAUDE_STDIN" ]; then cat > "$FAKE_CLAUDE_STDIN"; else cat > /dev/null; fi
[ "$FAKE_CLAUDE_EXIT" = "1" ] && { echo "fake-fehler" >&2; exit 1; }
cat "$FAKE_CLAUDE_ANTWORT"
