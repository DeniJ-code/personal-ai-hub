#!/usr/bin/env python3
"""Löscht alle Nachrichten EINES Topics in der Zentrale-Gruppe (für /clear). Das Topic bleibt bestehen.

Achtung: NICHT messages.deleteTopicHistory benutzen – das löscht das ganze Topic (so macht es die App
beim „Topic löschen“). Darum werden die Nachrichten einzeln gelöscht, die Start-Nachricht des Topics
(ID = thread_id) bleibt stehen. Als Gruppenbesitzer geht das auch für Nachrichten älter als 48 h.

Kann absichtlich nur das: nur die Gruppe aus .env, nur ein Topic, nur löschen.
Aufruf: leeren.py <thread_id>     Ausgabe: Anzahl gelöschter Nachrichten
Exit 0 = ok, 2 = nicht angemeldet, 1 = Fehler
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemeinsam import chat_id, client_bauen  # noqa: E402


def main():
    if len(sys.argv) != 2 or not sys.argv[1].isdigit():
        raise SystemExit("Aufruf: leeren.py <thread_id>")
    thread_id = int(sys.argv[1])
    client = client_bauen()
    client.connect()
    try:
        if not client.is_user_authorized():
            print("Konto nicht angemeldet (anmelden.py ausführen)", file=sys.stderr)
            sys.exit(2)
        try:
            gruppe = client.get_input_entity(chat_id())
        except ValueError:
            client.get_dialogs()
            gruppe = client.get_input_entity(chat_id())

        # alle Nachrichten im Topic (Antworten auf die Start-Nachricht), ohne die Start-Nachricht selbst
        ids = [m.id for m in client.iter_messages(gruppe, reply_to=thread_id) if m.id != thread_id]
        for i in range(0, len(ids), 100):
            client.delete_messages(gruppe, ids[i:i + 100])
        print(len(ids))
    finally:
        client.disconnect()


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001
        print(f"FEHLER: {e}", file=sys.stderr)
        sys.exit(1)
