/**
 * CAST — Google Apps Script realtime backend
 * Deploy as a Web App: Execute as Me; access Anyone.
 * The Vercel pages use JSONP for reads and a no-cors text/plain POST for writes.
 */
const CAST_VERSION = "1.0.0";
const CAST_DB_NAME = "Cast Live Database";
const CAST_EVENTS_SHEET = "Events";
const CAST_STATE_KEY = "CAST_SHARED_STATE";
const CAST_SPREADSHEET_KEY = "CAST_SPREADSHEET_ID";

function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = String(p.action || "health");
  let result;
  try {
    if (action === "health") {
      result = { ok: true, service: "Cast Apps Script", version: CAST_VERSION, time: new Date().toISOString() };
    } else if (action === "poll") {
      result = castPoll_(Number(p.since || 0), Math.min(250, Math.max(1, Number(p.limit || 100))));
    } else if (action === "latest") {
      result = { ok: true, latestId: castLatestId_() };
    } else if (action === "state") {
      result = { ok: true, state: castGetState_() };
    } else {
      result = { ok: false, error: "Unknown action: " + action };
    }
  } catch (err) {
    result = { ok: false, error: String(err && err.message || err) };
  }
  return castOutput_(result, p.callback);
}

function doPost(e) {
  let result;
  try {
    const raw = e && e.postData && e.postData.contents || "{}";
    const body = JSON.parse(raw);
    const action = String(body.action || "");
    if (action === "event") {
      result = castAppendEvent_(body);
    } else if (action === "state") {
      result = castSaveState_(body.state || {});
    } else {
      throw new Error("Unknown POST action.");
    }
  } catch (err) {
    result = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function castOutput_(data, callback) {
  const json = JSON.stringify(data);
  if (callback) {
    const safe = String(callback).replace(/[^a-zA-Z0-9_.$]/g, "");
    return ContentService.createTextOutput(safe + "(" + json + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function castGetSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(CAST_SPREADSHEET_KEY);
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { props.deleteProperty(CAST_SPREADSHEET_KEY); }
  }
  const ss = SpreadsheetApp.create(CAST_DB_NAME);
  const sheet = ss.getSheets()[0];
  sheet.setName(CAST_EVENTS_SHEET);
  sheet.appendRow(["id", "created_at", "event_name", "payload_json", "sender_id", "sender_role"]);
  sheet.setFrozenRows(1);
  props.setProperty(CAST_SPREADSHEET_KEY, ss.getId());
  return ss;
}

function castEventsSheet_() {
  const ss = castGetSpreadsheet_();
  let sheet = ss.getSheetByName(CAST_EVENTS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CAST_EVENTS_SHEET);
    sheet.appendRow(["id", "created_at", "event_name", "payload_json", "sender_id", "sender_role"]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function castAppendEvent_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = castEventsSheet_();
    const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    const eventName = String(body.eventName || "").slice(0, 100);
    if (!eventName) throw new Error("eventName is required.");
    const payload = body.payload == null ? {} : body.payload;
    sheet.appendRow([id, new Date(), eventName, JSON.stringify(payload), String(body.senderId || "").slice(0, 100), String(body.senderRole || "").slice(0, 40)]);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function castPoll_(since, limit) {
  const sheet = castEventsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: true, events: [], latestId: since };
  const start = Math.max(2, lastRow - 5000 + 1);
  const rows = sheet.getRange(start, 1, lastRow - start + 1, 6).getValues();
  const events = [];
  let latestId = since;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const id = Number(r[0]) || 0;
    if (id <= since) continue;
    latestId = Math.max(latestId, id);
    let payload = {};
    try { payload = JSON.parse(String(r[3] || "{}")); } catch (e) {}
    events.push({ id: id, created_at: r[1] instanceof Date ? r[1].toISOString() : String(r[1]), event_name: String(r[2]), payload: payload, sender_id: String(r[4] || ""), sender_role: String(r[5] || "") });
    if (events.length >= limit) break;
  }
  return { ok: true, events: events, latestId: latestId };
}

function castGetState_() {
  const raw = PropertiesService.getScriptProperties().getProperty(CAST_STATE_KEY);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

function castSaveState_(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("State must be an object.");
  PropertiesService.getScriptProperties().setProperty(CAST_STATE_KEY, JSON.stringify(state));
  return { ok: true, state: state, updatedAt: new Date().toISOString() };
}

/** Run once from the Apps Script editor to create the backing spreadsheet. */
function setupCastDatabase() {
  const ss = castGetSpreadsheet_();
  Logger.log("Cast database ready: " + ss.getUrl());
  return ss.getUrl();
}

function castLatestId_() {
  const sheet = castEventsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  return Number(sheet.getRange(lastRow, 1).getValue()) || 0;
}
\nfunction castLatestId_() {\n  const sheet = castEventsSheet_();\n  const lastRow = sheet.getLastRow();\n  if (lastRow < 2) return 0;\n  return Number(sheet.getRange(lastRow, 1).getValue()) || 0;\n}\n