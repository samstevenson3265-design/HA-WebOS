# HA-WebOS

**HA Home**: Home Assistant on an LG webOS TV, made for the remote control. Built for a rooted LG C4, and it works on other webOS TVs too.

![Home screen](docs/home.png)

It talks to Home Assistant directly over the local network (WebSocket API), so there's no cloud, no add-on and nothing to change on the Home Assistant side.

## What it does

| Page | What's there |
| --- | --- |
| Home | Greeting and a live summary, your **pinned** devices, everything **on now**, and your rooms |
| *Your dashboard* (e.g. "Our Home") | Your own Home Assistant dashboard, laid out the way you set it up (see below) |
| Rooms | Rooms grouped by floor, with temperature and lights on; open one to see all its devices |
| Lights, Climate, Media, Cameras, Switches, Security, Scenes, Sensors | Everything of that kind, grouped by room |
| Everything | Every entity, grouped by type |
| Search | Find any device by name or room |
| Settings | Connection, which dashboard, hidden entities, start page, clock, camera mode, screen saver |

- **OK** turns lights and switches on/off, runs scenes and scripts, and plays/pauses media. **Hold OK** (or press green) for all the controls.
- Light panel: brightness, warmth, colours and effects. Climate: target temperature (sent once you stop pressing, so radiator valves aren't flooded), modes and presets. Media: artwork, play/pause, volume, sources and sound modes. Covers, locks (unlock asks twice), alarm keypad, vacuums, fans, number and select helpers.
- Cameras open full screen as a live view (falls back to snapshots); ◀ ▶ flips between cameras.
- Sensors show a 24-hour chart; weather shows a 7-day forecast.
- Updates live. If Home Assistant drops out it says so, reconnects by itself and keeps your place.
- A dark screen saver with a drifting clock kicks in after 10 minutes without a key press, so a dashboard left open doesn't burn into an OLED panel (change or turn off in Settings).

| | |
| --- | --- |
| ![Room](docs/room.png) | ![Light controls](docs/light.png) |
| ![Thermostat](docs/climate.png) | ![Media player](docs/media.png) |

## Your own dashboard

The second item in the menu is your Home Assistant dashboard: the one the companion app opens, unless you pick another in Settings. The app reads its layout from Home Assistant and redraws it for the TV:

- each view is a tab along the top, and each heading or titled card becomes a section;
- every card's devices appear in the same order, with the names, icons and tap actions you gave them (a button that runs a script or sets a temperature does the same on the TV);
- badges and Mushroom chips become a row of pills, markdown cards show as text with templates filled in, and area cards open that room;
- cards that only show up in certain conditions (visibility, conditional cards) appear and disappear as they do on your phone;
- when you save a change to the dashboard in Home Assistant, the TV updates straight away.

It copies the layout and controls, not the styling: card-mod, button-card looks and backgrounds aren't reproduced. Cards the TV can't show (maps, calendars, web pages, energy graphs) are left out. Button-card names written as JavaScript (`[[[ ... ]]]`) fall back to the device's own name.

To open the app straight onto it: **Settings → Open on → My dashboard**.

![Your dashboard on the TV](docs/dashboard.png)

## Install

### From the Homebrew Channel

In the Homebrew Channel, open **Settings**, add this repository, then find **HA Home** in the app list and install it:

```
https://raw.githubusercontent.com/samstevenson3265-design/HA-WebOS/main/webosbrew/apps.json
```

New versions show up there with an **Update** button.

### Over SSH

Needs a rooted TV with SSH. The .ipk is in [`webosbrew/`](webosbrew).

```sh
scp com.sam.hawebos_1.1.0_all.ipk root@TV-IP:/tmp/
ssh root@TV-IP
luna-send -i luna://com.webos.appInstallService/dev/install '{"id":"com.ares.defaultName","ipkUrl":"/tmp/com.sam.hawebos_1.1.0_all.ipk","subscribe":true}'
```

Press Ctrl+C once it says `installed`. The app appears as **HA Home**.

> **"DRM error -302" / "Failed to identify a proper DRM file"** means the app was installed through the TV's store installer, which expects an LG-signed app. Uninstall it and use one of the two methods above: both use the developer install path, which doesn't check DRM.

## First time: connect it to Home Assistant

You only do this once; the TV keeps a long-lived token. Pick whichever is easiest.

![Setup screen](docs/setup.png)

**1. With your phone (easiest).** Scan the QR code on the TV, enter your Home Assistant address (e.g. `http://192.168.0.10:8123`), then either sign in with your username and password (2-factor codes work) or paste a long-lived access token. Your phone and the TV need to be on the same network. The TV swaps a sign-in for its own long-lived token and doesn't keep your password.

**2. With the remote.** Type the address, then your username and password, or an access token. Press OK on a box to bring up the keyboard.

**3. From Home Assistant.** If the TV is set up in Home Assistant's LG webOS integration, run this once from Developer tools → Actions (use your TV's entity and a token from your profile → Security → Long-lived access tokens):

```yaml
action: webostv.command
target:
  entity_id: media_player.your_tv
data:
  command: system.launcher/launch
  payload:
    id: com.sam.hawebos
    params:
      haUrl: http://192.168.0.10:8123
      token: YOUR_LONG_LIVED_TOKEN
```

**4. Over SSH.**

```sh
luna-send -n 1 luna://com.webos.applicationManager/launch '{"id":"com.sam.hawebos","params":{"haUrl":"http://192.168.0.10:8123","token":"YOUR_LONG_LIVED_TOKEN"}}'
```

Use the address the TV can reach. Your local `http://IP:8123` is best; a remote `https://` address works too if the TV trusts its certificate.

## The remote

| Key | Does |
| --- | --- |
| ▲ ▼ ◀ ▶ | Move. On a slider, ◀ ▶ change it (hold to speed up) |
| OK | Turn on/off, run, or open |
| Hold OK / green | All controls for that device |
| Red | Pin or unpin the device on Home |
| Yellow | Search |
| Blue | Settings |
| ▶ ❚❚ ■ ⏩ ⏪ | Control the media player that's open |
| CH + / CH − | Jump three rows |
| BACK | Close, go back, then leave the app |

The Magic Remote pointer works too: point and click, and click and hold for all controls.

## Open it from automations

Launch parameters can open a page or device. For example, show the front door camera when the doorbell rings:

```yaml
action: webostv.command
target:
  entity_id: media_player.your_tv
data:
  command: system.launcher/launch
  payload:
    id: com.sam.hawebos
    params:
      entity: camera.front_door
```

`entity` opens any device's controls (cameras open full screen). `page` can be `dashboard`, `dashboard:<view path>` (e.g. `dashboard:heating`), `rooms`, `room:<area_id>`, `category:lights` (or `climate`, `media`, `cameras`, `switches`, `security`, `scenes`, `sensors`), `everything`, `search` or `settings`.

## If something's wrong

- **Can't reach Home Assistant.** Check the address from the TV's point of view: usually `http://` (not `https://`), the local IP, and `:8123`. The app keeps retrying; Try again and Change connection are on screen.
- **"No longer accepts this TV's token".** The token was deleted in Home Assistant (profile → Security). Connect again.
- **Phone page won't open.** The phone must be on the same network as the TV, and the app must be open on the setup screen. The page uses port 8911 and a one-time code in the QR link.
- **A device is missing.** Hidden entities and config/diagnostic ones are left out; turn on *Show hidden & diagnostic entities* in Settings.
- **The wrong dashboard shows.** The app uses the default dashboard Home Assistant reports for your user. Pick the right one in **Settings → My dashboard**.
- **Something on your dashboard is missing on the TV.** It's probably a card type the TV can't draw (map, calendar, web page) or a custom card with no device in it.

## Build and test

Needs Node.js, the webOS CLI (`npm install -g @webos-tools/cli`) and, for the UI tests, Chrome or Chromium.

```sh
npm install
npm test          # service tests + UI tests (headless Chrome, 1920x1080) against a fake Home Assistant
npm run mock      # just the fake Home Assistant on http://127.0.0.1:18123, to poke at the app in a browser
npm run package   # builds dist/com.sam.hawebos_<version>_all.ipk
npm run release   # ES5 check, build, then update webosbrew/ (the Homebrew Channel listing)
```

To publish a new version: bump `version` in `app/appinfo.json` (and `service/package.json`), run `npm run release`, then commit and push.

Set `CHROME_PATH` if Chrome isn't at `/usr/bin/google-chrome`. `node tools/screenshots.js` redraws the pictures in `docs/`, and `python3 tools/make-icons.py` redraws the icons.

## How it works

```
app/        the TV app (plain ES5 JavaScript, no build step, so older webOS versions run it too)
  js/hass.js        WebSocket connection: auth, live states (subscribe_entities), registries, reconnects
  js/model.js       names, rooms, state text, colours, quick actions, page grouping
  js/nav.js         remote control navigation (nearest element in the pressed direction)
  js/components.js  tiles, room cards, buttons, sliders, charts, toasts
  js/detail.js      the controls panel for each kind of device, and the camera viewer
  js/views.js       the pages
  js/dashboard.js   reads your Home Assistant dashboard and turns its views and cards into TV pages
  js/setup.js       first-run setup (phone QR, remote, sign-in -> long-lived token)
  js/app.js         sidebar, header, page history, keys, screen saver, start-up
service/    webOS JS service, only used during setup
  pairing.js        phone setup page on port 8911 (one-time code, locks after 10 wrong tries)
  halogin.js        username/password sign-in (the TV's web engine blocks these HTTP calls; the service doesn't)
  phone/            the phone page
tests/      fake Home Assistant, service tests, UI tests
tools/      Homebrew Channel listing, ES5 check, icons, screenshots
webosbrew/  the listing (apps.json), icon and current .ipk the Homebrew Channel installs
```

Everything stays on your network. The token is stored only on the TV; a password typed during sign-in is used once and not saved.
