/**
 * ZEMP deadline digest — paste into script.google.com while signed in to the Zypp mailbox the
 * emails should come from (e.g. no-reply@zypp.app). Mail is sent as that account, so no DNS,
 * SMTP or email provider is needed.
 *
 * Setup (once):
 *   1. Project Settings → Script properties → add:
 *        ZEMP_API      = https://<your-backend>.onrender.com/api/v1   (the backend, not Vercel)
 *        DIGEST_SECRET = the same value as DIGEST_SECRET on the backend
 *   2. Run `sendDeadlineDigest` once and approve the permissions.
 *   3. Run `installDailyTrigger` once — the digest then goes out every morning at ~9 AM.
 *
 * Daily report (yesterday's done / late / missed tasks per team):
 *   1. Add script property REPORT_TO = comma-separated emails, e.g. a@zypp.app,b@zypp.app
 *   2. Run `sendDailyReport` once to test, then `installDailyReportTrigger` (10 AM IST, Tuesday–Saturday;
 *      set the project time zone to India in Project Settings).
 */
function sendDeadlineDigest() {
  var props = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch(props.getProperty('ZEMP_API') + '/digest/deadlines', {
    headers: { 'x-digest-secret': props.getProperty('DIGEST_SECRET') },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('ZEMP returned ' + res.getResponseCode() + ': ' + res.getContentText());
  var emails = JSON.parse(res.getContentText()).data || [];
  emails.forEach(function (e) {
    MailApp.sendEmail({ to: e.to, subject: e.subject, body: e.body, name: 'ZEMP', noReply: true });
  });
  Logger.log('Sent ' + emails.length + ' digest email(s).');
}

function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDeadlineDigest') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendDeadlineDigest').timeBased().everyDays(1).atHour(9).create();
}

function sendDailyReport() {
  var props = PropertiesService.getScriptProperties();
  var to = props.getProperty('REPORT_TO');
  if (!to) throw new Error('Set the REPORT_TO script property first.');
  var res = UrlFetchApp.fetch(props.getProperty('ZEMP_API') + '/digest/daily-report', {
    headers: { 'x-digest-secret': props.getProperty('DIGEST_SECRET') },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('ZEMP returned ' + res.getResponseCode() + ': ' + res.getContentText());
  var r = JSON.parse(res.getContentText()).data;
  MailApp.sendEmail({ to: to, subject: r.subject, body: 'Open this email in HTML view to see the report.', htmlBody: r.html, name: 'ZEMP', noReply: true,
    attachments: r.png ? [Utilities.newBlob(Utilities.base64Decode(r.png), 'image/png', 'ZEMP-Daily-Report.png')] : [] });
  Logger.log('Sent daily report to ' + to);
}

function installDailyReportTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReport') ScriptApp.deleteTrigger(t);
  });
  // Tue–Sat at 10 AM (project time zone); each run reports the previous day, i.e. Mon–Fri.
  [ScriptApp.WeekDay.TUESDAY, ScriptApp.WeekDay.WEDNESDAY, ScriptApp.WeekDay.THURSDAY, ScriptApp.WeekDay.FRIDAY, ScriptApp.WeekDay.SATURDAY]
    .forEach(function (day) {
      ScriptApp.newTrigger('sendDailyReport').timeBased().onWeekDay(day).atHour(10).create();
    });
}
