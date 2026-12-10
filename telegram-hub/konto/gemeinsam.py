"""Gemeinsames für die Konto-Skripte: Zugangsdaten lesen, Client bauen."""
import os

from telethon.sync import TelegramClient

HIER = os.path.dirname(os.path.abspath(__file__))
KONFIG = os.path.expanduser("~/.config/telegram-zentrale")
# Telethon hängt ".session" an. KONTO_SITZUNG nur für Tests (Kopie der Sitzung) setzen.
SITZUNG = os.environ.get("KONTO_SITZUNG") or os.path.join(KONFIG, "konto")


def _env(pfad):
    werte = {}
    try:
        with open(pfad, encoding="utf-8") as f:
            for zeile in f:
                if "=" in zeile and not zeile.lstrip().startswith("#"):
                    k, v = zeile.split("=", 1)
                    werte[k.strip()] = v.strip().strip("'\"")
    except FileNotFoundError:
        pass
    return werte


def chat_id():
    return int(_env(os.path.join(HIER, "..", ".env"))["CHAT_ID"])


def client_bauen():
    geheim = _env(os.path.join(KONFIG, "env"))
    if not geheim.get("TG_API_ID") or not geheim.get("TG_API_HASH"):
        raise SystemExit("FEHLER: TG_API_ID / TG_API_HASH fehlen in ~/.config/telegram-zentrale/env")
    os.umask(0o077)  # neue Dateien (Sitzung) nur für den eigenen Benutzer lesbar
    proxy = None
    if os.environ.get("KONTO_PROXY"):  # nur für Tests in der Claude-Sandbox (HTTP-Proxy)
        from urllib.parse import urlparse
        u = urlparse(os.environ["KONTO_PROXY"])
        proxy = {"proxy_type": "http", "addr": u.hostname, "port": u.port,
                 "username": u.username, "password": u.password, "rdns": True}
    return TelegramClient(SITZUNG, int(geheim["TG_API_ID"]), geheim["TG_API_HASH"],
                          device_model="VPS Zentrale (nur /clear)", proxy=proxy)
