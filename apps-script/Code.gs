/**
 * HumindHub email OTP service (Google Apps Script).
 *
 * Runs on Google's servers under the site owner's Google account and sends login codes from that
 * Gmail address. The code is created, stored (hashed) and checked here, never in the web page.
 *
 * Deploy: Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 * Copy the Web app URL into OTP_ENDPOINT in html/index.html.
 *
 * API (POST, body is JSON text):
 *   {"action":"send",   "email":"a@b.com"}                -> {"ok":true} | {"ok":false,"error":"..."}
 *   {"action":"verify", "email":"a@b.com", "code":"123456"} -> {"ok":true} | {"ok":false,"error":"..."}
 */

var CODE_TTL_SECONDS = 600;        // a code works for 10 minutes
var MAX_VERIFY_TRIES = 5;          // wrong guesses before the code is destroyed
var RESEND_COOLDOWN_SECONDS = 60;  // minimum gap between emails to one address
var MAX_SENDS_PER_HOUR = 5;        // per email address
var KEEP_DAILY_QUOTA = 5;          // stop sending before Gmail's daily limit is used up
var APP_NAME = 'HumindHub';
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function doGet() {
  return json_({ ok: true, service: 'HumindHub OTP', remainingDailyEmails: MailApp.getRemainingDailyQuota() });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  var email = String(req.email || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return json_({ ok: false, error: 'Enter a valid email address.' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'Server is busy. Please try again.' });
  try {
    if (req.action === 'send') return json_(send_(email));
    if (req.action === 'verify') return json_(verify_(email, String(req.code || '')));
    return json_({ ok: false, error: 'Bad request.' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Something went wrong. Please try again.' });
  } finally {
    lock.releaseLock();
  }
}

function send_(email) {
  var cache = CacheService.getScriptCache();
  var now = Date.now();
  var rateKey = 'rate:' + keyFor_(email);
  var rate = JSON.parse(cache.get(rateKey) || '{"sends":[]}');
  rate.sends = rate.sends.filter(function (t) { return now - t < 3600 * 1000; });

  var last = rate.sends.length ? rate.sends[rate.sends.length - 1] : 0;
  var wait = Math.ceil((last + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000);
  if (wait > 0) return { ok: false, error: 'Please wait ' + wait + ' seconds before asking for another code.', retryAfter: wait };
  if (rate.sends.length >= MAX_SENDS_PER_HOUR) return { ok: false, error: 'Too many codes requested for this email. Try again in an hour.' };
  if (MailApp.getRemainingDailyQuota() <= KEEP_DAILY_QUOTA) return { ok: false, error: 'Login emails are paused for today. Please try again tomorrow.' };

  var code = randomCode_();
  cache.put('otp:' + keyFor_(email), JSON.stringify({ h: hash_(email, code), tries: 0, exp: now + CODE_TTL_SECONDS * 1000 }), CODE_TTL_SECONDS);
  rate.sends.push(now);
  cache.put(rateKey, JSON.stringify(rate), 3600);

  MailApp.sendEmail({
    to: email,
    name: APP_NAME,
    subject: 'Your ' + APP_NAME + ' login code: ' + code,
    body: 'Your ' + APP_NAME + ' login code is ' + code + '\n\nIt expires in 10 minutes and works once.\n' +
          'Never share this code with anyone. ' + APP_NAME + ' will never ask you for it.\n\n' +
          'If you did not try to log in, you can ignore this email.',
    htmlBody:
      '<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;color:#17261f">' +
      '<h2 style="color:#1f6f4f;margin:0 0 12px">🌿 ' + APP_NAME + '</h2>' +
      '<p>Your login code is:</p>' +
      '<p style="font-size:32px;font-weight:bold;letter-spacing:8px;background:#e3f2ea;border-radius:10px;padding:12px;text-align:center;margin:8px 0">' + code + '</p>' +
      '<p>It expires in <b>10 minutes</b> and works once.</p>' +
      '<p style="color:#b3261e"><b>Never share this code with anyone.</b> ' + APP_NAME + ' will never ask you for it.</p>' +
      '<p style="color:#5d6f66;font-size:13px">If you did not try to log in, you can ignore this email.</p></div>'
  });
  return { ok: true };
}

function verify_(email, code) {
  code = code.replace(/\D/g, '');
  if (code.length !== 6) return { ok: false, error: 'Enter the 6-digit code.' };
  var cache = CacheService.getScriptCache();
  var key = 'otp:' + keyFor_(email);
  var rec = JSON.parse(cache.get(key) || 'null');
  var left_ms = rec ? rec.exp - Date.now() : 0;
  if (!rec || left_ms <= 0) { cache.remove(key); return { ok: false, error: 'This code has expired. Tap "Resend code".' }; }
  if (rec.tries >= MAX_VERIFY_TRIES) { cache.remove(key); return { ok: false, error: 'Too many wrong tries. Tap "Resend code" for a new one.' }; }
  if (!sameText_(hash_(email, code), rec.h)) {
    rec.tries += 1;
    if (rec.tries >= MAX_VERIFY_TRIES) cache.remove(key);
    else cache.put(key, JSON.stringify(rec), Math.max(1, Math.ceil(left_ms / 1000))); // keep the original expiry
    var left = MAX_VERIFY_TRIES - rec.tries;
    return { ok: false, error: left > 0 ? 'Wrong code. ' + left + ' tries left.' : 'Too many wrong tries. Tap "Resend code" for a new one.' };
  }
  cache.remove(key); // one use only
  return { ok: true };
}

// 6 digits from a v4 UUID (Utilities.getUuid uses a secure random source).
// Only the first 12 hex digits are used: they are fully random. Later positions contain fixed
// version/variant bits, which would make only a quarter of all codes possible.
function randomCode_() {
  var hex = Utilities.getUuid().replace(/-/g, '');
  var n = parseInt(hex.slice(0, 12), 16); // 48 random bits, exact in a JS number
  return ('000000' + (n % 1000000)).slice(-6);
}

// Codes are stored only as salted SHA-256 hashes, with a secret kept in Script Properties.
function secret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('OTP_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('OTP_SECRET', s); }
  return s;
}
function hash_(email, code) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret_() + '|' + email + '|' + code, Utilities.Charset.UTF_8));
}
function keyFor_(email) { return hash_(email, 'key').slice(0, 40); } // cache keys do not contain the email itself
function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Privacy clean-up: login emails sent by this script stay in the Gmail "Sent" folder. This moves
 * any older than 30 days to the Bin (Gmail deletes Bin items permanently after 30 more days).
 * Run installCleanup() once from the editor to schedule it daily.
 */
function cleanupSentLoginEmails() {
  var query = 'in:sent subject:"Your ' + APP_NAME + ' login code" older_than:30d';
  var total = 0, threads;
  do {
    threads = GmailApp.search(query, 0, 100);
    if (threads.length) GmailApp.moveThreadsToTrash(threads);
    total += threads.length;
  } while (threads.length === 100 && total < 2000);
  console.log('Moved ' + total + ' old login email threads to the Bin.');
}

function installCleanup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'cleanupSentLoginEmails') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cleanupSentLoginEmails').timeBased().everyDays(1).atHour(3).create();
  cleanupSentLoginEmails();
}
