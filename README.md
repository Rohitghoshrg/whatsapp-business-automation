<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:0B0033,50:3B1D8F,100:00C9FF&height=230&section=header&text=WhatsApp%20Business%20Automation%20%F0%9F%9A%80&fontSize=46&fontColor=ffffff&animation=twinkling&desc=3-stage%20client%20messaging%20%C2%B7%208%20smart%20features%20%C2%B7%20safety%20first&descSize=17&descAlignY=72" alt="WhatsApp Business Automation 🚀"/>
</p>

<p align="center">✨ ⭐ 🌌 ⭐ ✨ &nbsp;·&nbsp; <i>Thousands of stars, one universe of code</i> &nbsp;·&nbsp; ✨ ⭐ 🌌 ⭐ ✨</p>
<p align="center">☀️ 🌍 🔴 Mars · 🪐 Saturn · 🌙 Moon · ☄️ Shooting Stars · 🔭 Telescope · 👨‍🚀 Astronaut · 🚀 Rocket · 🌌 Nebula ✨</p>


<p align="center">
  <img src="https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js"/>
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=white" alt="JavaScript"/>
  <img src="https://img.shields.io/badge/WhatsApp-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp"/>
  <img src="https://img.shields.io/badge/Automation-3B1D8F?style=for-the-badge&logo=zapier&logoColor=white" alt="Automation"/>
</p>

# WhatsApp Business Automation

Professional client messaging and follow-up system for business client outreach (v2.1). Sends 3-stage
message templates from a **normal WhatsApp account** (linked device / WhatsApp Web).
Dashboard: **http://localhost:3000**

## Screenshots

![Message templates](screenshots/1-message-templates.png)
![Smart features](screenshots/2-smart-features.png)
![Daily sheet and contacts](screenshots/3-contacts-message-preview.png)

## How to run (Windows PC)

1. Install Node.js (LTS) from https://nodejs.org if not installed.
2. Double-click **START.bat**.
   - It sets `PUPPETEER_EXECUTABLE_PATH` to your system Chrome automatically.
   - First run installs packages (`npm install`) — wait until it finishes.
   - It opens the dashboard at http://localhost:3000.
3. First time only: scan the QR code in the terminal with your phone
   (WhatsApp > Settings > Linked devices > Link a device).
4. Keep the terminal window open while sending. Close it to stop the system.

Manual alternative: open a terminal in this folder, run `npm install` once,
then `npm start`, then open http://localhost:3000.

## Core system (always available)

- **3 stage templates** — Stage 1 new client, Stage 2 follow-up, Stage 3 final/offer.
- **Add contacts** by uploading CSV/Excel (`name, phone, stage, business, area, message`
  plus ANY extra columns you add — see dynamic columns below)
  or pasting lines: `Name, Phone, Stage, Business, Area, Custom Message`.
- Bangladesh numbers in any format (017..., +88017..., 88017...) are normalized.
- **Random human-like delay** between messages (default 25-60 seconds).
- **Daily cap** (default 100, maximum 200) — see daily limit guidance below.
- **Red-signal daily warning**: at **80 sent today** an amber heads-up appears;
  at **100 sent today** a prominent **RED banner** warns: "You have messaged
  over 100 people today. It is better to stop messaging now — continuing may
  get your number restricted by WhatsApp." Starting a queue that would push
  today's total over 100 first asks for confirmation (Cancel = stop for today,
  recommended; OK = continue up to your cap, max 200).
- **Double-send protection**: `sent-log.json` remembers every number + stage sent;
  the same stage is never sent twice to the same number, even after restart.
- Start / Pause / Resume / Stop controls, live log, progress and counts.

## Daily spreadsheet customization (your everyday workflow)

Yes — you customize everything yourself, every day:

1. **Your sheet, your columns:** `name, phone, stage, business, area, message`
   - `name` — customer name (used by the `{name}` placeholder)
   - `phone` — WhatsApp number, any Bangladesh format (017..., +88017...)
   - `stage` — 1 = new client, 2 = follow-up, 3 = final/offer
   - `business`, `area` — optional, used by `{business}` / `{area}` placeholders
   - **`message` — per-customer custom message.** If you fill this cell, that
     client receives exactly that text instead of the stage template.
     `{name}`, `{business}`, `{area}` and every extra-column placeholder
     inside it are replaced automatically.
     Leave it empty and the client receives the stage template.
   - **ANY extra columns you add** — `offer`, `price`, `date`, `city`,
     `product`, `discount`, whatever your business needs. Each one becomes a
     placeholder: add a column called `offer`, write `{offer}` in a stage
     template or custom message, and every client automatically receives
     their own row's value. Two-word headers become one placeholder
     ("Offer Price" -> `{offer_price}`). Empty or unknown placeholders are
     removed cleanly, never sent raw. After upload/sync the dashboard shows
     the detected extra columns and each client's exact message preview.
2. **Add today's numbers** in Excel, CSV or Google Sheets — as many rows as you
   plan to message today (your target: 70-100/day).
3. **Load them** into the dashboard: Upload Sheet, paste lines, or Google Sheet
   Auto-Sync (feature 1, only when you switch it ON).
4. **Check the list** — the Message column shows **Custom** or **Template** with
   a preview of the exact text each client will receive.
5. **Press Start Sending.** Already-sent numbers are skipped automatically, so
   re-uploading yesterday's sheet with new rows added is safe.
6. **Stage templates** are edited anytime in dashboard section 1 (Save Templates).

Example rows (see `sample-contacts.csv`):

```csv
name,phone,stage,business,area,offer,price,message
Rahim,01712345678,1,Rahim Traders,Mirpur,20% off,15000,
Karim,01812345678,1,Karim Store,Uttara,Free demo,12000,"Hello {name}, {offer} for {business} this week, only {price} taka!"
```

Rahim gets the Stage 1 template; Karim gets his custom message with his name,
business, offer and price filled in from his row. You can also put `{offer}`
and `{price}` directly in a stage template, e.g.
"Hello {name}, this week {business} gets {offer} — full website only {price} taka."
and every client receives their own values automatically.

## Smart features — each one is YOUR choice (all OFF by default)

Nothing runs automatically unless you switch a feature **ON** in the dashboard.
Every feature has its own toggle switch; settings are saved in `settings.json`.

| # | Feature | What it does when ON |
|---|---------|----------------------|
| 1 | **Google Sheet Auto-Sync** | Imports contacts from a published Google Sheet CSV link. Use **Sync Now** on your order, and/or let it re-sync at the interval you set (minutes). Duplicates auto-skipped. To get the link: Google Sheet > File > Share > Publish to web > choose CSV > copy link. |
| 2 | **Auto Follow-Up** | After X days (you set it) with no reply, a client moves to the next stage (1 -> 2 -> 3) and the follow-up is queued/sent. **Run Follow-Up Check Now** does it on your order. |
| 3 | **Reply Check** | Listens for incoming replies, marks clients **Replied**, and stops their follow-ups. |
| 4 | **Daily Schedule** | Starts sending once a day at the time you set (syncs sheet + queues follow-ups first if those are ON). |
| 5 | **Image / PDF Attachment** | Upload a banner, price list or catalogue; it is sent with every stage message (message = caption). |
| 6 | **Personalized Messages** | `{business}` and `{area}` placeholders in stage templates are replaced from each client's sheet columns. `{name}` and extra-column placeholders like `{offer}` / `{price}` always work. |
| 7 | **Report & Export** | Daily sent/reply statistics on the dashboard + downloadable full CSV report. |
| 8 | **Number Check** | Verifies each number is on WhatsApp before sending; invalid numbers are marked failed. |

Feature action buttons (Sync Now, Run Follow-Up Check Now, report download)
refuse to run while their feature is OFF — you are always in control.

## Daily limit guidance (how many messages per day?)

There is **no official safe number** for a normal WhatsApp account. WhatsApp
restricts/bans numbers based on spam reports, blocks, and sending patterns —
not a published quota. Practical guidance:

- **New or rarely-used number:** start at **20-30/day**, increase slowly.
- **Your plan: 70-100/day** is the target; the default cap is 100.
- **Maximum recommended: 100/day**, with 25-60s+ random delays, only to people
  who know you or agreed to be contacted.
- **100-200/day:** the dashboard allows setting the cap up to 200 but shows a
  red warning above 100. At 150-200/day on a normal number the risk of a
  temporary restriction or permanent ban is **high**, especially with cold
  contacts. Only consider it on an old, trusted number with warm contacts,
  varied personalized messages, and replies coming in.
- Quality beats quantity: personalized messages, real replies, and low block
  rates keep a number healthy far better than raw volume.

## Files

- `START.bat` — one-click start (sets Chrome path, installs first time, opens dashboard)
- `server.js` — the system
- `public/index.html` — dashboard
- `templates.json` — 3 stage messages
- `settings.json` — delay, daily cap, and all 8 feature toggles/config
- `sent-log.json` — double-send protection (created automatically)
- `replies.json` — recorded replies (created automatically)
- `uploads/` — attachment file storage
- `sample-contacts.csv` — example contact sheet format

<p align="center">✨ ⭐ 🌌 ⭐ ✨ ⭐ 🌌 ⭐ ✨ ⭐ 🌌 ⭐ ✨</p>

<p align="center">
  <b>🌠 Built under a sky full of stars by <a href="https://github.com/Rohitghoshrg">Rohit Ghosh</a></b><br/>
  Web Developer &amp; Digital Marketer · CSE, Southeast University · Dhaka, Bangladesh 🇧🇩<br/>
  <a href="https://rohitghoshrg.github.io/My-Portfolio/">🌐 Portfolio</a> ·
  <a href="https://www.linkedin.com/in/rohitghoshbd/">💼 LinkedIn</a> ·
  <a href="https://github.com/Rohitghoshrg">🐙 GitHub</a>
</p>

<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:00C9FF,50:3B1D8F,100:0B0033&height=110&section=footer&animation=twinkling" alt="footer"/>
</p>
