// WhatsApp Business Automation System
// Contacts (name, phone, stage, business, area, message + ANY extra columns
// like offer/price/city, usable as {offer}/{price}/{city} placeholders)
// from CSV/Excel, pasted text,
// or an optional Google Sheet. Sends 3 stage message templates through a
// NORMAL WhatsApp account linked as a device (WhatsApp Web).
// Dashboard: http://localhost:3000
//
// 8 optional features, EACH individually toggleable in the dashboard and
// DEFAULT OFF. A feature does nothing until Rohit enables it:
//   1. Google Sheet auto-sync   2. Auto follow-up     3. Reply check
//   4. Daily schedule           5. Image/PDF attach   6. Personalized text
//   7. Report + CSV export      8. Number check

const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 3000;
const TEMPLATES_FILE = path.join(__dirname, 'templates.json');
const SENT_LOG_FILE = path.join(__dirname, 'sent-log.json');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const REPLIES_FILE = path.join(__dirname, 'replies.json');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } });

// ---------- Settings (persisted, all features OFF by default) ----------
const DEFAULT_SETTINGS = {
  minDelaySec: 25,
  maxDelaySec: 60,
  dailyCap: 100, // Rohit's daily target is 70-100; allowed up to 200, red warning at 100 sent today
  features: {
    googleSheet:  { enabled: false, url: '', intervalMin: 60 },
    autoFollowUp: { enabled: false, afterDays: 2 },
    replyCheck:   { enabled: false },
    schedule:     { enabled: false, time: '10:00' },
    attachment:   { enabled: false, fileName: '' },
    personalized: { enabled: false },
    report:       { enabled: false },
    numberCheck:  { enabled: false }
  },
  lastSheetSyncAt: '',
  lastScheduleRunDate: ''
};

function mergeSettings(base, extra) {
  const out = JSON.parse(JSON.stringify(base));
  if (!extra || typeof extra !== 'object') return out;
  for (const key of ['minDelaySec', 'maxDelaySec', 'dailyCap', 'lastSheetSyncAt', 'lastScheduleRunDate']) {
    if (extra[key] !== undefined) out[key] = extra[key];
  }
  if (extra.features && typeof extra.features === 'object') {
    for (const name of Object.keys(out.features)) {
      if (extra.features[name] && typeof extra.features[name] === 'object') {
        Object.assign(out.features[name], extra.features[name]);
        out.features[name].enabled = !!out.features[name].enabled;
      }
    }
  }
  out.minDelaySec = Math.max(5, parseInt(out.minDelaySec) || 25);
  out.maxDelaySec = Math.max(out.minDelaySec, parseInt(out.maxDelaySec) || 60);
  out.dailyCap = Math.min(200, Math.max(1, parseInt(out.dailyCap) || 100));
  out.features.googleSheet.intervalMin = Math.max(5, parseInt(out.features.googleSheet.intervalMin) || 60);
  out.features.autoFollowUp.afterDays = Math.max(1, parseInt(out.features.autoFollowUp.afterDays) || 2);
  if (!/^\d{2}:\d{2}$/.test(out.features.schedule.time)) out.features.schedule.time = '10:00';
  return out;
}
function loadSettings() {
  try { return mergeSettings(DEFAULT_SETTINGS, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); }
  catch { return mergeSettings(DEFAULT_SETTINGS, null); }
}
function saveSettings() { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); }
let settings = loadSettings();
const feature = name => settings.features[name];

// ---------- State ----------
let waReady = false;
let waStatus = 'starting'; // starting | qr | ready | disconnected | disabled
let contacts = []; // {id,name,phone,chatId,stage,business,area,message,fields,fieldLabels,status,note,replied}
let queueRunning = false;
let queuePaused = false;
let logs = [];

function log(message) {
  const line = `[${new Date().toLocaleTimeString()}] ${message}`;
  logs.push(line);
  if (logs.length > 300) logs = logs.slice(-300);
  console.log(line);
}

// ---------- Templates, sent log, replies ----------
function loadTemplates() {
  try { return JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf8')); }
  catch { return { '1': '', '2': '', '3': '' }; }
}
function saveTemplates(t) { fs.writeFileSync(TEMPLATES_FILE, JSON.stringify(t, null, 2)); }

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
let sentLog = loadJson(SENT_LOG_FILE, {}); // "8801XXXXXXXXX-stage" -> {name,business,area,sentAt}
let replies = loadJson(REPLIES_FILE, {}); // "8801XXXXXXXXX" -> {at, preview}
const saveSentLog = () => fs.writeFileSync(SENT_LOG_FILE, JSON.stringify(sentLog, null, 2));
const saveReplies = () => fs.writeFileSync(REPLIES_FILE, JSON.stringify(replies, null, 2));

function sentTodayCount() {
  const today = new Date().toDateString();
  return Object.values(sentLog).filter(e => new Date(e.sentAt).toDateString() === today).length;
}

// ---------- Daily volume warning (red signal) ----------
// Amber heads-up at 80 sent today; RED warning at 100. Cap can still be set
// up to 200, but past 100 the dashboard tells Rohit to stop for the day.
const DAILY_AMBER_AT = 80;
const DAILY_RED_AT = 100;
const DAILY_RED_MESSAGE = '⚠️ You have messaged over 100 people today. It is better to stop messaging now — continuing may get your number restricted by WhatsApp.';
function dailyWarning(sentToday = sentTodayCount()) {
  const level = sentToday >= DAILY_RED_AT ? 'red' : sentToday >= DAILY_AMBER_AT ? 'amber' : 'none';
  return {
    level, sentToday, amberAt: DAILY_AMBER_AT, redAt: DAILY_RED_AT,
    message: level === 'red' ? DAILY_RED_MESSAGE
      : level === 'amber' ? `Heads up: ${sentToday} messages sent today. You are close to 100 — plan to stop soon to keep your number safe.`
      : ''
  };
}

// ---------- Phone normalization (Bangladesh first) ----------
function normalizePhone(raw) {
  if (raw === null || raw === undefined) return null;
  let digits = String(raw).replace(/[^\d]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01[3-9]\d{8}$/.test(digits)) digits = '88' + digits;
  else if (/^1[3-9]\d{8}$/.test(digits)) digits = '880' + digits;
  if (!/^8801[3-9]\d{8}$/.test(digits) && !/^\d{10,15}$/.test(digits)) return null;
  return digits + '@c.us';
}

function addContacts(rows) {
  let added = 0, invalid = 0;
  const seen = new Set(contacts.map(c => c.chatId + '-' + c.stage));
  for (const row of rows) {
    const name = String(row.name || '').trim() || 'Customer';
    const business = String(row.business || '').trim();
    const area = String(row.area || '').trim();
    const message = String(row.message || '').trim(); // per-customer custom message (optional)
    const stage = String(row.stage || '1').trim();
    const chatId = normalizePhone(row.phone);
    if (!chatId || !['1', '2', '3'].includes(stage)) { invalid++; continue; }
    const phone = chatId.replace('@c.us', '');
    const key = chatId + '-' + stage;
    let status = 'pending', note = '';
    if (seen.has(key)) { status = 'skipped-duplicate'; note = 'Same number + stage already in list'; }
    else if (sentLog[phone + '-' + stage]) { status = 'skipped-duplicate'; note = 'Already sent before (sent-log)'; }
    seen.add(key);
    contacts.push({
      id: contacts.length + 1, name, phone, chatId, stage, business, area, message,
      fields: (row.fields && typeof row.fields === 'object') ? row.fields : {},
      fieldLabels: (row.fieldLabels && typeof row.fieldLabels === 'object') ? row.fieldLabels : {},
      status, note, replied: !!replies[phone]
    });
    added++;
  }
  return { added, invalid };
}

// Header -> placeholder key: "Offer Price" -> "offer_price", "Discount %" -> "discount"
function fieldKey(header) {
  return String(header).trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

const CORE_ALIASES = {
  name: ['name', 'customer', 'client'],
  phone: ['phone', 'number', 'mobile', 'whatsapp'],
  stage: ['stage', 'type', 'client_type'],
  business: ['business', 'company', 'shop', 'business_name'],
  area: ['area', 'location', 'zone'],
  message: ['message', 'custom_message', 'custommessage', 'text', 'msg']
};
const CORE_KEYS = new Set(Object.values(CORE_ALIASES).flat());

// Core columns map to fixed fields; EVERY other column (offer, price, date,
// city, product, discount, anything Rohit adds) is kept per-contact in
// `fields` so {column_name} placeholders work in templates/custom messages.
function normalizeRows(rows) {
  return rows.map(r => {
    const byKey = {};   // normalized header -> {label, value}
    Object.keys(r).forEach(k => {
      const key = fieldKey(k);
      if (key && !(key in byKey)) byKey[key] = { label: String(k).trim(), value: r[k] };
    });
    const pick = aliases => {
      for (const a of aliases) {
        const hit = byKey[a];
        if (hit && String(hit.value ?? '').trim() !== '') return hit.value;
      }
      return '';
    };
    const fields = {}, fieldLabels = {};
    for (const [key, hit] of Object.entries(byKey)) {
      if (CORE_KEYS.has(key)) continue; // core columns are not "extra"
      fields[key] = hit.value === null || hit.value === undefined ? '' : String(hit.value).trim();
      fieldLabels[key] = hit.label;
    }
    // A lone "city" column also fills area (old sheets), while staying
    // available as the {city} placeholder / detected extra column.
    let area = pick(CORE_ALIASES.area);
    if (!String(area).trim() && fields.city) area = fields.city;
    return {
      name: pick(CORE_ALIASES.name),
      phone: pick(CORE_ALIASES.phone),
      stage: pick(CORE_ALIASES.stage) || '1',
      business: pick(CORE_ALIASES.business),
      area,
      message: pick(CORE_ALIASES.message),
      fields, fieldLabels
    };
  });
}

// Extra columns detected across the current contact list, in first-seen order.
function detectedExtraColumns() {
  const seen = new Map();
  for (const c of contacts) {
    for (const [key, label] of Object.entries(c.fieldLabels || {})) {
      if (!seen.has(key)) seen.set(key, label);
    }
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label, placeholder: '{' + key + '}' }));
}

// Small CSV parser (handles quoted fields) for Google Sheet published CSV.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).map(cells => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cells[i] || ''; });
    return obj;
  });
}

// ---------- WhatsApp client (normal account, linked device) ----------
const proxyUrl = process.env.WA_PROXY || ''; // no proxy by default (PC use)
const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      ...(proxyUrl ? ['--proxy-server=' + proxyUrl] : [])],
    ...(process.env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH } : {})
  }
});

client.on('qr', async qr => {
  waStatus = 'qr';
  console.log('\nScan this QR code with your normal WhatsApp:');
  console.log('WhatsApp > Settings > Linked devices > Link a device\n');
  qrcode.generate(qr, { small: true });
  try {
    const qrPath = path.join(__dirname, 'qr.png');
    await QRCode.toFile(qrPath, qr, { width: 512, margin: 2 });
    log('QR PNG saved: ' + qrPath);
  } catch (err) { log('QR PNG save failed: ' + err.message); }
});
client.on('ready', () => { waReady = true; waStatus = 'ready'; log('WhatsApp connected and ready.'); });
client.on('authenticated', () => log('WhatsApp authenticated.'));
client.on('auth_failure', msg => { waStatus = 'disconnected'; log('Auth failure: ' + msg); });
client.on('disconnected', reason => { waReady = false; waStatus = 'disconnected'; log('WhatsApp disconnected: ' + reason); });

// Feature 3: Reply check — only acts when enabled in the dashboard.
client.on('message', msg => {
  if (!feature('replyCheck').enabled || msg.fromMe) return;
  if (!msg.from || !msg.from.endsWith('@c.us')) return; // ignore groups/status
  const phone = msg.from.replace('@c.us', '');
  replies[phone] = { at: new Date().toISOString(), preview: String(msg.body || '').slice(0, 120) };
  saveReplies();
  let marked = 0;
  for (const c of contacts) {
    if (c.phone === phone && !c.replied) { c.replied = true; marked++; }
  }
  log(`REPLY received from ${phone}${marked ? ` (${marked} contact(s) marked replied; follow-ups stopped for them)` : ''}`);
});

if (process.env.WA_DISABLE === '1') {
  waStatus = 'disabled';
  log('WhatsApp init disabled (WA_DISABLE=1) — dashboard test mode, nothing will be sent.');
} else {
  client.initialize().catch(err => log('WhatsApp init error: ' + err.message));
}

// ---------- Message building ----------
function tidyMessage(text) {
  return text.replace(/[ \t]{2,}/g, ' ').replace(/ ([,.!?;:])/g, '$1').trim();
}

// Replace {name}, {business}, {area}, {phone}, {stage} and ANY extra sheet
// column placeholder ({offer}, {price}, {city}, ...) with this row's values.
// Unknown or empty placeholders are removed cleanly — never leaked raw.
function fillPlaceholders(text, contact, gateBusinessArea) {
  const values = { ...(contact.fields || {}) };
  values.name = contact.name;
  values.phone = contact.phone;
  values.stage = contact.stage;
  if (gateBusinessArea && !feature('personalized').enabled) {
    // Stage templates keep the Personalized toggle for {business}/{area};
    // extra custom columns always work.
    values.business = '';
    values.area = '';
  } else {
    values.business = contact.business || contact.name;
    values.area = contact.area || '';
  }
  return tidyMessage(String(text).replace(/\{([^{}]+)\}/g, (match, rawKey) => {
    const value = values[fieldKey(rawKey)];
    return value === null || value === undefined ? '' : String(value);
  }));
}

function buildMessage(template, contact) {
  // Per-customer custom message from the sheet's "message" column wins over
  // the stage template; all placeholders are replaced in it.
  if (contact.message && contact.message.trim()) {
    return fillPlaceholders(contact.message, contact, false);
  }
  return fillPlaceholders(template, contact, true);
}

function attachmentPath() {
  const name = feature('attachment').fileName;
  if (!name) return '';
  const p = path.join(UPLOAD_DIR, path.basename(name));
  return fs.existsSync(p) ? p : '';
}

// ---------- Send queue ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
function randomDelayMs() {
  const min = Math.max(5, settings.minDelaySec), max = Math.max(min, settings.maxDelaySec);
  return (min + Math.random() * (max - min)) * 1000;
}

async function runQueue() {
  if (queueRunning) return;
  queueRunning = true; queuePaused = false;
  log('Send queue started.');
  const templates = loadTemplates();

  for (const contact of contacts) {
    if (!queueRunning) break;
    while (queuePaused) { await sleep(1000); if (!queueRunning) break; }
    if (contact.status !== 'pending') continue;

    if (sentTodayCount() >= settings.dailyCap) {
      log(`Daily cap (${settings.dailyCap}) reached. Queue stopped.`);
      break;
    }
    if (!waReady) { log('WhatsApp not connected. Queue stopped.'); break; }

    const template = templates[contact.stage] || '';
    if (!template.trim() && !(contact.message && contact.message.trim())) {
      contact.status = 'failed'; contact.note = `Stage ${contact.stage} template is empty`;
      log(`FAILED ${contact.name} (${contact.phone}): empty template`);
      continue;
    }
    const message = buildMessage(template, contact);

    try {
      // Feature 8: Number check — only when enabled.
      if (feature('numberCheck').enabled) {
        const registered = await client.isRegisteredUser(contact.chatId);
        if (!registered) {
          contact.status = 'failed'; contact.note = 'Number not on WhatsApp (number check)';
          log(`FAILED ${contact.name} (${contact.phone}): not on WhatsApp`);
          continue;
        }
      }
      // Feature 5: Image/PDF attachment — only when enabled and a file is uploaded.
      const attach = feature('attachment').enabled ? attachmentPath() : '';
      if (attach) {
        const media = MessageMedia.fromFilePath(attach);
        await client.sendMessage(contact.chatId, media, { caption: message });
      } else {
        await client.sendMessage(contact.chatId, message);
      }
      contact.status = 'sent'; contact.note = new Date().toLocaleString();
      sentLog[contact.phone + '-' + contact.stage] = {
        name: contact.name, business: contact.business, area: contact.area,
        customMessage: !!(contact.message && contact.message.trim()),
        fields: contact.fields || {}, fieldLabels: contact.fieldLabels || {},
        sentAt: new Date().toISOString()
      };
      saveSentLog();
      log(`SENT ${contact.message ? 'custom message' : 'stage ' + contact.stage} -> ${contact.name} (${contact.phone})${attach ? ' [with attachment]' : ''}`);
      const warn = dailyWarning();
      if (warn.level === 'red' && warn.sentToday === DAILY_RED_AT) log('🔴 RED WARNING: ' + DAILY_RED_MESSAGE);
      else if (warn.level === 'amber' && warn.sentToday === DAILY_AMBER_AT) log('🟠 ' + warn.message);
    } catch (err) {
      contact.status = 'failed'; contact.note = err.message;
      log(`FAILED ${contact.name} (${contact.phone}): ${err.message}`);
    }

    const morePending = contacts.some(c => c.status === 'pending');
    if (morePending && queueRunning) {
      const wait = randomDelayMs();
      log(`Waiting ${Math.round(wait / 1000)}s before next message...`);
      await sleep(wait);
    }
  }
  queueRunning = false; queuePaused = false;
  log('Send queue finished/stopped.');
}

// ---------- Feature 1: Google Sheet auto-sync (only when enabled) ----------
async function syncGoogleSheet(source) {
  const cfg = feature('googleSheet');
  if (!cfg.enabled) throw new Error('Google Sheet sync is OFF. Enable it in the dashboard first.');
  if (!cfg.url) throw new Error('Paste the published Google Sheet CSV URL first.');
  const res = await fetch(cfg.url);
  if (!res.ok) throw new Error('Google Sheet fetch failed: HTTP ' + res.status);
  const text = await res.text();
  const rows = normalizeRows(parseCsv(text));
  const result = addContacts(rows);
  settings.lastSheetSyncAt = new Date().toISOString();
  saveSettings();
  log(`Google Sheet sync (${source}): ${result.added} added, ${result.invalid} invalid (duplicates auto-skipped).`);
  return { ...result, extraColumns: detectedExtraColumns() };
}

// ---------- Feature 2: Auto follow-up (only when enabled) ----------
function checkFollowUps(source) {
  const cfg = feature('autoFollowUp');
  if (!cfg.enabled) throw new Error('Auto follow-up is OFF. Enable it in the dashboard first.');
  const cutoff = Date.now() - cfg.afterDays * 24 * 60 * 60 * 1000;
  const rows = [];
  for (const [key, entry] of Object.entries(sentLog)) {
    const [phone, stageStr] = key.split('-');
    const stage = parseInt(stageStr);
    if (stage >= 3) continue;
    if (new Date(entry.sentAt).getTime() > cutoff) continue;
    if (sentLog[phone + '-' + (stage + 1)]) continue;      // next stage already sent
    if (feature('replyCheck').enabled && replies[phone]) continue; // replied: stop
    rows.push({
      name: entry.name || 'Customer', phone, stage: String(stage + 1),
      business: entry.business || '', area: entry.area || '', message: '',
      fields: entry.fields || {}, fieldLabels: entry.fieldLabels || {}
    });
  }
  const result = addContacts(rows);
  log(`Auto follow-up check (${source}): ${result.added} follow-up contact(s) queued for next stage.`);
  if (result.added && waReady && contacts.some(c => c.status === 'pending')) runQueue();
  return result;
}

// ---------- Background timers (each feature checks its own toggle) ----------
setInterval(async () => {
  // Feature 1 interval sync
  const gs = feature('googleSheet');
  if (gs.enabled && gs.url) {
    const last = settings.lastSheetSyncAt ? new Date(settings.lastSheetSyncAt).getTime() : 0;
    if (Date.now() - last >= gs.intervalMin * 60 * 1000) {
      try { await syncGoogleSheet('auto interval'); }
      catch (err) { log('Google Sheet auto-sync failed: ' + err.message); }
    }
  }
  // Feature 2 hourly check
  if (feature('autoFollowUp').enabled) {
    try { checkFollowUps('hourly'); } catch (err) { log('Auto follow-up failed: ' + err.message); }
  }
}, 60 * 60 * 1000);

setInterval(async () => {
  // Feature 4: Daily schedule — only when enabled, once per day at set time.
  const sch = feature('schedule');
  if (!sch.enabled) return;
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const today = now.toDateString();
  if (hhmm !== sch.time || settings.lastScheduleRunDate === today) return;
  settings.lastScheduleRunDate = today;
  saveSettings();
  log(`Schedule triggered at ${sch.time}.`);
  if (feature('googleSheet').enabled) {
    try { await syncGoogleSheet('schedule'); } catch (err) { log('Schedule sheet sync failed: ' + err.message); }
  }
  if (feature('autoFollowUp').enabled) {
    try { checkFollowUps('schedule'); } catch (err) { log('Schedule follow-up failed: ' + err.message); }
  }
  if (waReady && contacts.some(c => c.status === 'pending')) runQueue();
  else log('Schedule: nothing pending or WhatsApp not connected, nothing sent.');
}, 30 * 1000);

// ---------- Feature 7: Report ----------
function buildReport() {
  const today = new Date().toDateString();
  const byStage = { '1': 0, '2': 0, '3': 0 };
  let sentTotal = 0, sentToday = 0;
  for (const [key, entry] of Object.entries(sentLog)) {
    sentTotal++;
    if (new Date(entry.sentAt).toDateString() === today) {
      sentToday++;
      const stage = key.split('-')[1];
      if (byStage[stage] !== undefined) byStage[stage]++;
    }
  }
  const repliesToday = Object.values(replies)
    .filter(r => new Date(r.at).toDateString() === today).length;
  return {
    date: today, sentToday, sentByStageToday: byStage, sentTotalAllTime: sentTotal,
    repliesToday, repliesTotal: Object.keys(replies).length,
    contactsInList: contacts.length,
    pending: contacts.filter(c => c.status === 'pending').length,
    failedInList: contacts.filter(c => c.status === 'failed').length,
    dailyCap: settings.dailyCap
  };
}
function reportCsv() {
  const lines = ['phone,name,business,area,stage,custom_message,sent_at,replied,replied_at'];
  for (const [key, entry] of Object.entries(sentLog)) {
    const [phone, stage] = key.split('-');
    const reply = replies[phone];
    const cell = v => '"' + String(v || '').replace(/"/g, '""') + '"';
    lines.push([phone, cell(entry.name), cell(entry.business), cell(entry.area),
      stage, entry.customMessage ? 'yes' : 'no', entry.sentAt, reply ? 'yes' : 'no', reply ? reply.at : ''].join(','));
  }
  return lines.join('\n');
}

// ---------- API ----------
app.get('/api/state', (req, res) => {
  const templates = loadTemplates();
  const contactsWithPreview = contacts.map(c => ({
    ...c,
    customMessage: !!(c.message && c.message.trim()),
    messagePreview: buildMessage(templates[c.stage] || '', c)
  }));
  res.json({
    waStatus, waReady, contacts: contactsWithPreview, settings, logs,
    extraColumns: detectedExtraColumns(),
    templates,
    sentToday: sentTodayCount(),
    dailyWarningLevel: dailyWarning().level,
    dailyWarning: dailyWarning(),
    dailyCapWarning: settings.dailyCap > 100,
    queueRunning, queuePaused,
    report: feature('report').enabled ? buildReport() : null,
    counts: {
      total: contacts.length,
      pending: contacts.filter(c => c.status === 'pending').length,
      sent: contacts.filter(c => c.status === 'sent').length,
      failed: contacts.filter(c => c.status === 'failed').length,
      skipped: contacts.filter(c => c.status === 'skipped-duplicate').length,
      replied: contacts.filter(c => c.replied).length
    }
  });
});

app.post('/api/templates', (req, res) => {
  const t = { '1': String(req.body['1'] || ''), '2': String(req.body['2'] || ''), '3': String(req.body['3'] || '') };
  saveTemplates(t);
  log('Templates saved.');
  res.json({ ok: true });
});

// Saves core settings and/or any feature toggle/config (persisted).
app.post('/api/settings', (req, res) => {
  settings = mergeSettings(settings, req.body || {});
  saveSettings();
  const on = Object.entries(settings.features).filter(([, v]) => v.enabled).map(([k]) => k);
  log('Settings saved. Features ON: ' + (on.length ? on.join(', ') : 'none (all off)'));
  res.json({ ok: true, settings, dailyCapWarning: settings.dailyCap > 100 });
});

app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    const result = addContacts(normalizeRows(rows));
    log(`Uploaded ${req.file.originalname}: ${result.added} contacts added, ${result.invalid} invalid rows skipped.` +
      (detectedExtraColumns().length ? ` Extra columns detected: ${detectedExtraColumns().map(c => c.placeholder).join(' ')}` : ''));
    res.json({ ok: true, ...result, extraColumns: detectedExtraColumns() });
  } catch (err) {
    res.status(400).json({ error: 'Could not read file: ' + err.message });
  }
});

// Paste: one per line "Name, Phone, Stage, Business, Area, Message"
// (fields after Phone optional; Message is everything after the 5th comma,
// so a custom message may itself contain commas)
app.post('/api/paste', (req, res) => {
  const text = String(req.body.text || '');
  const defaultStage = String(req.body.defaultStage || '1');
  const rows = text.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const parts = line.split(/[,\t;]/).map(p => p.trim());
    if (parts.length >= 3) return { name: parts[0], phone: parts[1], stage: parts[2], business: parts[3] || '', area: parts[4] || '', message: parts.slice(5).join(', ') };
    if (parts.length === 2) return { name: parts[0], phone: parts[1], stage: defaultStage };
    return { name: 'Customer', phone: parts[0], stage: defaultStage };
  });
  const result = addContacts(rows);
  log(`Pasted contacts: ${result.added} added, ${result.invalid} invalid.`);
  res.json({ ok: true, ...result });
});

app.post('/api/clear', (req, res) => { contacts = []; log('Contact list cleared.'); res.json({ ok: true }); });

app.post('/api/start', (req, res) => {
  if (!waReady) return res.status(400).json({ error: 'WhatsApp not connected yet. Scan the QR code in the terminal first.' });
  if (!contacts.some(c => c.status === 'pending')) return res.status(400).json({ error: 'No pending contacts.' });
  runQueue();
  res.json({ ok: true });
});
app.post('/api/pause', (req, res) => { queuePaused = !queuePaused; log(queuePaused ? 'Queue paused.' : 'Queue resumed.'); res.json({ ok: true, queuePaused }); });
app.post('/api/stop', (req, res) => { queueRunning = false; queuePaused = false; log('Queue stop requested.'); res.json({ ok: true }); });

// Feature action endpoints: each refuses to run while its toggle is OFF.
app.post('/api/gsheet/sync', async (req, res) => {
  try { res.json({ ok: true, ...(await syncGoogleSheet('manual')) }); }
  catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/followup/run', (req, res) => {
  try { res.json({ ok: true, ...checkFollowUps('manual') }); }
  catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/attachment', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const safeName = path.basename(req.file.originalname).replace(/[^\w.\- ]/g, '_');
  fs.writeFileSync(path.join(UPLOAD_DIR, safeName), req.file.buffer);
  settings.features.attachment.fileName = safeName;
  saveSettings();
  log(`Attachment uploaded: ${safeName} (sent only while Attachment feature is ON).`);
  res.json({ ok: true, fileName: safeName });
});
app.get('/api/report', (req, res) => {
  if (!feature('report').enabled) return res.status(403).json({ error: 'Report feature is OFF. Enable it in the dashboard first.' });
  res.json({ ok: true, report: buildReport() });
});
app.get('/api/report.csv', (req, res) => {
  if (!feature('report').enabled) return res.status(403).send('Report feature is OFF. Enable it in the dashboard first.');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="whatsapp-report.csv"');
  res.send(reportCsv());
});

app.listen(PORT, () => {
  console.log(`\nDashboard: http://localhost:${PORT}`);
  console.log('All 8 optional features are OFF until enabled in the dashboard.');
  console.log('If a QR code appears below, scan it with your normal WhatsApp (Linked devices).\n');
});
