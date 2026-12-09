import { addDays, dayKey, startOfDay } from '@zemp/shared';
import type { SeedTask } from '../../data/store.service.js';
import type { StoreService } from '../../data/store.service.js';
import { isTestAccount } from '../reports/team-report.js';

export interface DailyReportEmail {
  subject: string;
  html: string;
  /** The same report drawn as SVG, for a PNG attachment. */
  svg: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const C: Record<string, string> = {
  bg: '#0b1324', panel: '#131f3a', panel2: '#0f1a31', line: '#22304f', ink: '#f2f5fb', muted: '#8a9bbd',
  teal: '#14c3a6', green: '#22c37a', purple: '#8b5cf6', pink: '#e0508f', amber: '#f5a524', red: '#e5484d', blue: '#4f8cff',
};
const PERSON = ['pink', 'teal', 'green', 'purple', 'blue', 'amber'];
const AV: Record<string, [string, string]> = {
  pink: ['#3a1a2a', '#ff8fb6'], teal: ['#0b2a26', '#5eead4'], green: ['#0c2a1c', '#6ee7a8'],
  purple: ['#22163f', '#c4b5fd'], blue: ['#0f2347', '#93b8ff'], amber: ['#33240a', '#ffd08a'],
};
const TAG = { done: ['#0c2e22', '#6ff0c2'], late: ['#3a2a0c', '#ffc65c'], miss: ['#3a1216', '#ff8a8e'] } as const;
const tag = (text: string, k: keyof typeof TAG) =>
  `<span style="background:${TAG[k][0]};color:${TAG[k][1]};font-size:12px;font-weight:800;letter-spacing:.04em;padding:3px 9px;border-radius:6px;white-space:nowrap">${text}</span>`;
const first = (name: string) => name.split(/\s+/)[0] ?? name;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const section = (text: string, border: string, color: string) =>
  `<div style="margin-top:18px;background:${C.panel2};border-left:5px solid ${border};padding:6px 14px;font-weight:700;letter-spacing:.05em;font-size:14px;color:${color}">${text}</div>`;
const row = (title: string, sub: string, right: string, border: string, alert: boolean) =>
  `<table width="100%" cellspacing="0" cellpadding="0" style="margin-top:6px;background:${alert ? '#2a0f14' : C.panel2};border-left:5px solid ${alert ? C.red : border}"><tr>
    <td style="padding:8px 14px"><div style="font-size:16px;${alert ? 'color:#ff6b70;font-weight:700' : `color:${C.ink}`}">${title}</div><div style="font-size:13px;color:${alert ? '#f0a0a3' : C.muted}">${sub}</div></td>
    <td style="padding:8px 14px;text-align:right;width:1%">${right}</td></tr></table>`;

// --- SVG card (same layout as the HTML, fixed 740px width; sharp turns it into a PNG) ---
const W = 740, X = 28, IW = W - 2 * X;
const FONT = 'DejaVu Sans, Segoe UI, Arial, sans-serif';
// shortcut: long titles are cut at 60 chars (no wrapping), fine for task titles; wrap if longer text appears.
const cut = (s: string, n = 60) => (s.length > n ? s.slice(0, n).replace(/&[a-z#0-9]*$/i, '') + '…' : s);
const tx = (x: number, y: number, size: number, fill: string, text: string, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${text}</text>`;
const pill = (xRight: number, y: number, text: string, k: keyof typeof TAG) => {
  const w = text.length * 8 + 18;
  return `<rect x="${xRight - w}" y="${y - 15}" width="${w}" height="22" rx="6" fill="${TAG[k][0]}"/>` +
    tx(xRight - w / 2, y + 1, 12, TAG[k][1], text, 'font-weight="800" text-anchor="middle"');
};

type Outcome = 'done' | 'late' | 'missed';
interface Item { title: string; daily: boolean; outcome: Outcome }

/** Yesterday's (org time zone) report: one card per team in the Daily Report Maker layout. */
export function buildDailyReport(store: StoreService, now: Date): DailyReportEmail {
  const tz = store.timeZone;
  const day = addDays(dayKey(now, tz), -1);
  const from = startOfDay(day, tz);
  const to = startOfDay(addDays(day, 1), tz);
  const fmt = (o: Intl.DateTimeFormatOptions) => from.toLocaleDateString('en-GB', { timeZone: tz, ...o });
  const longDate = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
  const weekday = fmt({ weekday: 'long' });

  const outcome = (t: SeedTask): Outcome =>
    t.status === 'COMPLETED' ? (t.completedAt && t.completedAt.getTime() > to.getTime() ? 'late' : 'done') : 'missed';
  const due = store.tasks.filter(
    (t) => t.status !== 'CANCELLED' && t.dueAt >= from && t.dueAt < to && !isTestAccount(store.findUser(t.assigneeId)),
  );

  let total = 0, done = 0, sy = 16;
  const cards: string[] = [];
  const svgCards: string[] = [];
  for (const team of [...store.teams].sort((a, b) => a.name.localeCompare(b.name))) {
    const tasks = due.filter((t) => t.teamId === team.id);
    if (!tasks.length) continue;
    const byId = new Map<string, Item[]>();
    for (const t of tasks) byId.set(t.assigneeId, [...(byId.get(t.assigneeId) ?? []), { title: esc(t.title), daily: t.repeatsDaily, outcome: outcome(t) }]);
    // A current member with nothing due that day uploaded no work: count it as one missed item.
    for (const m of store.memberships) {
      const u = store.findUser(m.userId);
      if (m.teamId === team.id && !m.leftAt && m.userId !== team.ownerId && u?.isActive && !isTestAccount(u) && !byId.has(m.userId))
        byId.set(m.userId, [{ title: 'No tasks uploaded for the day', daily: false, outcome: 'missed' }]);
    }
    const members = [...byId].map(([id, items]) => ({ name: store.findUser(id)?.name ?? 'Unknown', items })).sort((a, b) => a.name.localeCompare(b.name));
    const admin = team.ownerId ? store.findUser(team.ownerId)?.name : undefined;
    const all = members.flatMap((m) => m.items);
    const tDone = all.filter((x) => x.outcome !== 'missed').length;
    const tMissed = all.length - tDone;
    total += all.length;
    done += tDone;

    let h = `<div style="background:${C.panel};border-left:6px solid ${C.teal};border-radius:0 12px 12px 0;padding:16px 20px">
      <table width="100%" cellspacing="0" cellpadding="0"><tr><td>
        <div style="color:${C.muted};letter-spacing:.06em;font-size:13px">${longDate} · ${weekday}</div>
        <div style="font-size:30px;font-weight:800;color:${C.ink};margin:2px 0 4px">${esc(team.name)} Team Report</div>
        <div style="color:${C.muted};font-size:15px">Daily report · ${members.length} member${members.length === 1 ? '' : 's'} active${admin ? ` · Admin: ${esc(admin)}` : ''}</div>
      </td><td style="vertical-align:top;text-align:right;width:1%"><div style="background:#1b2c52;border-radius:8px;padding:6px 12px;font-size:14px;color:${C.muted};text-align:center;line-height:1.2"><b style="color:${C.teal};display:block;font-size:18px">${fmt({ day: 'numeric' })}</b>${fmt({ month: 'short' }).toUpperCase()}</div></td></tr></table></div>`;

    const daily = members.map((m) => ({ m, list: m.items.filter((i) => i.daily) })).filter((r) => r.list.length);
    if (daily.length) {
      h += section('📌 DAILY COMMITMENTS', C.amber!, C.amber!);
      daily.forEach(({ m, list }, i) => {
        const ok = list.filter((x) => x.outcome !== 'missed'), miss = list.filter((x) => x.outcome === 'missed');
        const titles = (l: Item[]) => l.map((x) => x.title).join(' · ');
        const none = !ok.length;
        h += row((none ? '⚠ ' : '') + esc(first(m.name)), none ? `Not done: ${titles(list)}` : miss.length ? `Missed: ${titles(miss)}` : `All done: ${titles(list)}`,
          tag(`${ok.length} / ${list.length} DONE`, miss.length ? 'miss' : 'done'), C[PERSON[i % PERSON.length]!]!, none);
      });
    }

    if (tMissed) {
      h += section(`⚠ MISSED TASKS · ${tMissed}`, C.red!, '#ff8a8e');
      for (const m of members) for (const x of m.items) if (x.outcome === 'missed')
        h += row(x.title, `${esc(first(m.name))}${x.daily ? ' · daily task' : ''}`, tag('MISSED', 'miss'), C.red!, true);
    }

    h += section('✂ COMPLETED WORK', C.purple!, '#c4b5fd');
    members.forEach((m, i) => {
      const c = PERSON[i % PERSON.length]!, [bg, fg] = AV[c]!;
      const ok = m.items.filter((x) => x.outcome !== 'missed').length;
      if (i) h += `<div style="border-top:1px solid ${C.line};margin:16px 6px 0"></div>`;
      h += `<table cellspacing="0" cellpadding="0" style="margin:16px 0 6px 6px"><tr>
        <td style="width:44px;height:44px;border-radius:50%;background:${bg};color:${fg};text-align:center;font-weight:800;font-size:16px">${initials(m.name)}</td>
        <td style="padding-left:12px"><div style="font-size:22px;font-weight:800;color:${C.ink};border-bottom:3px solid ${C[c]};display:inline-block">${esc(first(m.name))}</div>
        <div style="color:${C.muted};font-size:13px;margin-top:3px">${ok} done, ${m.items.length - ok} missed · ${Math.round((100 * ok) / m.items.length)}%</div></td></tr></table>`;
      if (!ok) h += `<div style="color:${C.muted};font-size:14px;margin-left:20px">Nothing completed for this day.</div>`;
      for (const x of [...m.items].sort((a, b) => Number(a.outcome === 'missed') - Number(b.outcome === 'missed'))) {
        const miss = x.outcome === 'missed', col = miss ? C.red : C[c];
        h += `<div style="border-left:4px solid ${col};margin:6px 0 0 14px;padding:2px 0 2px 12px;font-size:15px;color:${miss ? '#ff8a8e' : C.ink}">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${col};margin-right:8px"></span>${x.title}
          ${miss ? tag('MISSED', 'miss') : x.outcome === 'late' ? tag('DONE LATE', 'late') : tag('DONE', 'done')}${x.daily ? ` <span style="color:${C.muted};font-size:12px">daily</span>` : ''}</div>`;
      }
    });

    const stat = (n: string | number, l: string, col: string) =>
      `<td style="background:${C.panel};border-top:5px solid ${col};border-radius:0 0 8px 8px;text-align:center;padding:8px 0"><div style="font-size:30px;font-weight:800;color:${C.ink}">${n}</div><div style="font-size:13px;color:${C.muted}">${l}</div></td>`;
    h += `<table width="100%" cellspacing="6" style="margin-top:18px"><tr>${stat(all.length, 'Tasks Due', C.blue!)}${stat(tDone, 'Completed', C.green!)}${stat(tMissed, 'Missed', C.red!)}${stat(`${Math.round((100 * tDone) / all.length)}%`, 'Completion', C.teal!)}</tr></table>
      <div style="border-top:1px solid ${C.line};margin-top:14px;padding-top:12px;text-align:center;color:${C.muted};font-size:13px">${esc(team.name)} Team · ZEMP · ${fmt({ day: 'numeric', month: 'short', year: 'numeric' })}</div>`;
    // SVG version of this card.
    let y = 28;
    const g: string[] = [];
    const sec = (text: string, color: string) => {
      g.push(`<rect x="${X}" y="${y}" width="${IW}" height="30" fill="${C.panel2}"/><rect x="${X}" y="${y}" width="5" height="30" fill="${color}"/>`,
        tx(X + 18, y + 20, 14, color, text, 'font-weight="700" letter-spacing="0.7"'));
      y += 36;
    };
    const srow = (title: string, sub: string, right: (ty: number) => string, border: string, alert: boolean) => {
      g.push(`<rect x="${X}" y="${y}" width="${IW}" height="50" fill="${alert ? '#2a0f14' : C.panel2}"/><rect x="${X}" y="${y}" width="5" height="50" fill="${alert ? C.red : border}"/>`,
        tx(X + 18, y + 22, 16, alert ? '#ff6b70' : C.ink!, cut(title), alert ? 'font-weight="700"' : ''),
        tx(X + 18, y + 40, 13, alert ? '#f0a0a3' : C.muted!, cut(sub, 80)), right(y + 30));
      y += 56;
    };
    g.push(`<rect x="${X}" y="${y}" width="${IW}" height="96" rx="12" fill="${C.panel}"/><rect x="${X}" y="${y}" width="6" height="96" fill="${C.teal}"/>`,
      tx(X + 26, y + 26, 13, C.muted!, `${longDate} · ${weekday}`, 'letter-spacing="0.8"'),
      tx(X + 26, y + 60, 30, C.ink!, `${esc(team.name)} Team Report`, 'font-weight="800"'),
      tx(X + 26, y + 84, 15, C.muted!, `Daily report · ${members.length} member${members.length === 1 ? '' : 's'} active${admin ? ` · Admin: ${esc(admin)}` : ''}`),
      `<rect x="${X + IW - 66}" y="${y + 14}" width="50" height="46" rx="8" fill="#1b2c52"/>`,
      tx(X + IW - 41, y + 35, 18, C.teal!, fmt({ day: 'numeric' }), 'font-weight="800" text-anchor="middle"'),
      tx(X + IW - 41, y + 52, 13, C.muted!, fmt({ month: 'short' }).toUpperCase(), 'text-anchor="middle"'));
    y += 112;
    if (daily.length) {
      sec('DAILY COMMITMENTS', C.amber!);
      daily.forEach(({ m, list }, i) => {
        const ok = list.filter((x) => x.outcome !== 'missed'), miss = list.filter((x) => x.outcome === 'missed');
        const titles = (l: Item[]) => l.map((x) => x.title).join(' · ');
        const none = !ok.length;
        srow(esc(first(m.name)), none ? `Not done: ${titles(list)}` : miss.length ? `Missed: ${titles(miss)}` : `All done: ${titles(list)}`,
          (ty) => pill(X + IW - 14, ty, `${ok.length} / ${list.length} DONE`, miss.length ? 'miss' : 'done'), C[PERSON[i % PERSON.length]!]!, none);
      });
    }
    if (tMissed) {
      sec(`MISSED TASKS · ${tMissed}`, '#ff8a8e');
      for (const m of members) for (const x of m.items) if (x.outcome === 'missed')
        srow(x.title, `${esc(first(m.name))}${x.daily ? ' · daily task' : ''}`, (ty) => pill(X + IW - 14, ty, 'MISSED', 'miss'), C.red!, true);
    }
    sec('COMPLETED WORK', '#c4b5fd');
    members.forEach((m, i) => {
      const c = PERSON[i % PERSON.length]!, [bg, fg] = AV[c]!;
      const ok = m.items.filter((x) => x.outcome !== 'missed').length;
      if (i) { g.push(`<rect x="${X + 6}" y="${y + 4}" width="${IW - 12}" height="1" fill="${C.line}"/>`); y += 10; }
      g.push(`<circle cx="${X + 28}" cy="${y + 28}" r="22" fill="${bg}"/>`, tx(X + 28, y + 34, 16, fg, initials(m.name), 'font-weight="800" text-anchor="middle"'),
        tx(X + 62, y + 26, 22, C.ink!, esc(first(m.name)), 'font-weight="800"'), `<rect x="${X + 62}" y="${y + 31}" width="${first(m.name).length * 14}" height="3" fill="${C[c]}"/>`,
        tx(X + 62, y + 50, 13, C.muted!, `${ok} done, ${m.items.length - ok} missed · ${Math.round((100 * ok) / m.items.length)}%`));
      y += 64;
      for (const x of [...m.items].sort((a, b) => Number(a.outcome === 'missed') - Number(b.outcome === 'missed'))) {
        const miss = x.outcome === 'missed', col = miss ? C.red! : C[c]!;
        g.push(`<rect x="${X + 14}" y="${y}" width="4" height="24" fill="${col}"/><circle cx="${X + 32}" cy="${y + 12}" r="4" fill="${col}"/>`,
          tx(X + 44, y + 17, 15, miss ? '#ff8a8e' : C.ink!, cut(x.title, 56) + (x.daily ? ' (daily)' : '')),
          pill(X + IW - 14, y + 16, miss ? 'MISSED' : x.outcome === 'late' ? 'DONE LATE' : 'DONE', miss ? 'miss' : x.outcome === 'late' ? 'late' : 'done'));
        y += 30;
      }
    });
    y += 14;
    const sw = (IW - 18) / 4;
    ([[all.length, 'Tasks Due', C.blue], [tDone, 'Completed', C.green], [tMissed, 'Missed', C.red], [`${Math.round((100 * tDone) / all.length)}%`, 'Completion', C.teal]] as const)
      .forEach(([n, l, col], i) => {
        const sx = X + i * (sw + 6);
        g.push(`<rect x="${sx}" y="${y}" width="${sw}" height="74" rx="6" fill="${C.panel}"/><rect x="${sx}" y="${y}" width="${sw}" height="5" fill="${col}"/>`,
          tx(sx + sw / 2, y + 44, 30, C.ink!, String(n), 'font-weight="800" text-anchor="middle"'), tx(sx + sw / 2, y + 64, 13, C.muted!, l, 'text-anchor="middle"'));
      });
    y += 90;
    g.push(`<rect x="${X}" y="${y}" width="${IW}" height="1" fill="${C.line}"/>`,
      tx(W / 2, y + 26, 13, C.muted!, `${esc(team.name)} Team · ZEMP · ${fmt({ day: 'numeric', month: 'short', year: 'numeric' })}`, 'text-anchor="middle"'));
    y += 44;
    svgCards.push(`<g transform="translate(0,${sy})">${g.join('')}</g>`);
    sy += y + 16;

    cards.push(`<div style="max-width:680px;margin:0 auto 28px;background:${C.bg};padding:28px">${h}</div>`);
  }

  const html = `<div style="background:${C.bg};padding:16px 0;font-family:Segoe UI,Arial,sans-serif">${
    cards.join('') || `<p style="color:${C.muted};text-align:center">No tasks were due on ${longDate}.</p>`}</div>`;
  const missed = total - done;
  if (!svgCards.length) { svgCards.push(tx(W / 2, 60, 15, C.muted!, `No tasks were due on ${longDate}.`, 'text-anchor="middle"')); sy = 100; }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${sy}" font-family="${FONT}"><rect width="100%" height="100%" fill="${C.bg}"/>${svgCards.join('')}</svg>`;
  return { subject: `ZEMP Daily Report — ${weekday}, ${longDate}: ${done}/${total} done${missed ? `, ${missed} missed` : ''}`, html, svg };
}
