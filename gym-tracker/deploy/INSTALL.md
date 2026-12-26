# Install (Linux server with systemd and Tailscale)

1. Copy the folder to `/opt/gym-tracker` and create a user: `sudo useradd -r -s /usr/sbin/nologin gymapp && sudo chown -R gymapp /opt/gym-tracker`
2. Config: `cp config/config.example.json config/config.json` (port 8741, `erlaubterLogin` still empty).
3. Service: `sudo cp deploy/gym-tracker.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now gym-tracker`
4. Check: `curl -s http://127.0.0.1:8741/api/state | head -c 100` (JSON with `plan`).
5. Publish inside your tailnet only (own HTTPS port, so other apps can keep 443):
   `sudo tailscale serve --bg --https=8444 8741` → open `https://<server>.<tailnet>.ts.net:8444`
6. Lock it to your login: `journalctl -u gym-tracker -n 20` shows `Tailscale-Login gesehen: …`.
   Put that value into `erlaubterLogin` in `config/config.json`, then `sudo systemctl restart gym-tracker`.
7. Phone/PC: "Add to home screen" / "Install app" (PWA).

Data lives in `daten/state.json` (+ `.bak`). Backup = copy the `daten/` folder.
If the file is damaged at start, the app keeps it as `daten/state.defekt-<timestamp>.json` (plus the last `.bak`), logs one line and starts with the empty plan.
