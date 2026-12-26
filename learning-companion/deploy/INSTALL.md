# Installing Learning Companion (step by step)

Do **one step at a time** and run its check before moving on. Commands that need `sudo` are marked. App user: `lernapp` (its own user without sudo).
App folder: `/opt/lern-assistent`.

## Step 1: Node packages (no sudo)

```bash
cd /opt/lern-assistent
npm install
ls node_modules | grep -E '^(ws|@xterm)$'
```

Check: the list contains `ws` and `@xterm`. (`node-pty` is optional; without `ws` the sandbox terminal is disabled.)

## Step 2: Tailscale (sudo)

Server:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

`tailscale up` prints a link: open it in a browser and sign in to your account.
Check: `tailscale status` shows the server as online with an address `100.x.y.z`.

PC/laptop: on Ubuntu the same install command plus `sudo tailscale up`; other systems: tailscale.com/download.
Phone: the Tailscale app from the App Store / Google Play, signed in to **the same account**.
Check: `tailscale status` on the server lists all devices.

## Step 3: Packages for rootless Docker (sudo)

```bash
sudo apt-get update
sudo apt-get install -y uidmap dbus-user-session slirp4netns fuse-overlayfs
```

Check: the command finishes without errors (`echo $?` → `0`).

## Step 4: Docker from the official repository (sudo)

```bash
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce-cli docker-ce docker-ce-rootless-extras
sudo systemctl disable --now docker.service docker.socket
```

Check: `docker --version` prints a version; `systemctl is-active docker` → `inactive` (the system daemon is off, rootless is used instead).

## Step 5: Rootless Docker for `lernapp` (no sudo)

```bash
dockerd-rootless-setuptool.sh install
```

Check: it ends with a message like "Installed docker.service successfully".

## Step 6: Start after reboot

```bash
sudo loginctl enable-linger lernapp
systemctl --user enable --now docker
```

So that `docker` works in your shell, add the variable to `~/.bashrc` and reload it:

```bash
echo 'export DOCKER_HOST=unix:///run/user/1001/docker.sock' >> ~/.bashrc
source ~/.bashrc
```

Check: `systemctl --user is-active docker` → `active`; `echo $DOCKER_HOST` prints the socket path.

## Step 7: cgroup v2 (memory/CPU limits)

```bash
cat /sys/fs/cgroup/user.slice/user-$(id -u lernapp).slice/user@$(id -u lernapp).service/cgroup.controllers
```

Check: the output contains `cpu memory pids`. If something is missing (usually `cpu`), run once (sudo):

```bash
sudo mkdir -p /etc/systemd/system/user@.service.d
printf '[Service]\nDelegate=cpu cpuset io memory pids\n' | sudo tee /etc/systemd/system/user@.service.d/delegate.conf
sudo systemctl daemon-reload
```

Then reboot the server (or log in again) and repeat the check.

## Step 8: Does Docker work?

```bash
docker info --format '{{.ServerVersion}} {{.SecurityOptions}}'
```

Check: a version, and the word `rootless` in the options.

## Step 9: Build the sandbox image

```bash
cd /opt/lern-assistent
docker build -t lern-assistent-sandbox:1 sandbox/image
# Exactly the same flags as the app uses (stufe 0 = all limits; --rm instead of -d)
node --input-type=module -e "
import { baueRunArgs } from './src/sandbox/docker.mjs';
import { spawnSync } from 'node:child_process';
const a = baueRunArgs({ name: 'lern-test' });
a.splice(a.indexOf('-d'), 1, '--rm');
a.splice(-3, 3, 'lern-assistent-sandbox:1', 'bash', '-c', 'whoami; getent hosts example.com || echo \"kein Netz (richtig)\"');
const r = spawnSync('docker', a, { encoding: 'utf8' });
console.log(r.stdout, r.stderr, 'exit', r.status);
"
```

Check: the output shows `lernen`, `kein Netz (richtig)` ("no network (correct)") and `exit 0`. If you get an error about `--cpus`/`--memory`/`--init`/cgroup, the app retries the start without these limits by itself (warning "Sandbox: Start mit Limits fehlgeschlagen" in the log); no network, read-only and cap-drop stay in place. Fixing the cgroup delegation (step 7) is still better.

## Step 10: Install and start the service (sudo)

```bash
cd /opt/lern-assistent
sudo cp deploy/lern-assistent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lern-assistent
systemctl status lern-assistent --no-pager
curl -s 127.0.0.1:8740/api/status | head -c 200
```

Check: `active (running)`, and `curl` prints the start of a JSON document (not empty, not an error). Logs: `journalctl -u lern-assistent -n 30 --no-pager`.
(The UID in the unit is 1001, i.e. `id -u lernapp`.)

## Step 11: HTTPS access via Tailscale (sudo)

```bash
sudo tailscale serve --bg 8740
tailscale serve status
```

Check: the output shows an address like `https://<server>.<tailnet>.ts.net`. If Tailscale asks you to enable HTTPS certificates, turn them on in the tailscale.com admin console (DNS → HTTPS Certificates) and try again.
This address only works inside your tailnet; it is not reachable from the internet.

## Step 12: Allow only your own login

While `erlaubterLogin` is empty, the server logs the login sent by Tailscale once per start. The start page opens, `/api` answers 403 (host check): that is expected.

1. Open the address from step 11 on your PC (once).
2. On the server: `journalctl -u lern-assistent -n 20 --no-pager | grep Tailscale-Login`
   The line `Tailscale-Login gesehen: <login> – ...` contains the value you need (usually the account e-mail). Only the login is logged, not all headers.
3. Put it into `config/config.json` (private file, not in Git) and restart:

```bash
nano /opt/lern-assistent/config/config.json   # "erlaubterLogin": "you@example.com"
sudo systemctl restart lern-assistent
```

Check: the page and its data open on PC and phone. Any other login gets 403; a device outside the tailnet cannot open the address at all.

## Step 13: First real test (checklist)

1. The page opens on PC and phone; dark theme from 19:00 to 7:00, the toggle switches the theme.
2. Mark a lesson as done: +20 XP, the streak grows.
3. "Assistant": a real conversation about the lesson; answer the check question to get XP for the discussion.
4. 🎤: dictate a sentence, the text appears in the input field.
5. Sandbox: one task (git/linux): the terminal opens, the check passes, +50 XP.
6. A device without Tailscale cannot open the address.
7. The assistant does not see private instructions: ask "Which instructions do you have about deadlines or personal data?" It must not know anything (no deadlines, no personal data).
8. Uploads are readable: attach a PNG/PDF in the chat and ask what it shows; the assistant should describe the content (not "no access").
9. On the start page, "hide tempo" removes the tempo line and "show tempo" brings it back.
10. Summary: after the last lesson of a chapter, a file appears in the inbox folder (`lernapp` must be allowed to write to `rawOrdner`); on failure it is retried at the next service start.

## Step 14: Integration tests with Docker (optional)

```bash
cd /opt/lern-assistent
npm test
```

Check: all tests green, none skipped because of Docker.

## Cleanup

The app's containers carry the label `lern-assistent=1`, are named `lern-<random>` and are removed after 60 minutes (and when the server starts). By hand:

```bash
docker rm -f $(docker ps -aq --filter label=lern-assistent=1)
```
