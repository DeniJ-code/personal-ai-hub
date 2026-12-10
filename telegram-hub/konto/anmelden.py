#!/usr/bin/env python3
"""Einmalige Anmeldung mit dem eigenen Telegram-Konto (für /clear).

Fragt Telefonnummer, Code und ggf. das Passwort der zweistufigen Bestätigung ab und speichert
die Sitzung in ~/.config/telegram-zentrale/konto.session (nur für den eigenen Benutzer lesbar, nie im Git).
Aufruf (im eigenen Terminal, nicht über Claude):
    konto/.venv/bin/python konto/anmelden.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gemeinsam import SITZUNG, chat_id, client_bauen  # noqa: E402


def main():
    client = client_bauen()
    client.start()  # fragt interaktiv nach Nummer, Code, 2FA-Passwort
    ich = client.get_me()
    client.get_dialogs()  # damit die Gruppe bekannt ist
    gruppe = client.get_entity(chat_id())
    client.disconnect()
    os.chmod(SITZUNG + ".session", 0o600)
    print(f"OK: angemeldet als {ich.first_name}, Gruppe „{gruppe.title}“ gefunden.")
    print("Die Sitzung siehst du in Telegram unter Einstellungen → Geräte und kannst sie dort jederzeit beenden.")


if __name__ == "__main__":
    main()
