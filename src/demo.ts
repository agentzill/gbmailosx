import type { Address, MailData, Message, Thread } from "./types";

/**
 * Demo Mode mailbox. Every person, company and address here is invented;
 * domains use the reserved example.com / .test / .example TLDs.
 */
export const ME: Address = { name: "You", email: "you@example.com" };

type Seed = {
  id: string;
  from: Address;
  subject: string;
  body: string;
  html?: string;
  ago: number; // minutes
  unread?: boolean;
  starred?: boolean;
  labels?: string[];
  location?: Thread["location"];
  category?: Thread["category"];
  plusTag?: string | null;
  reply?: { body: string; ago: number };
  attachments?: { filename: string; mime: string; bytes: number }[];
};

const P = {
  alex: { name: "Alex Rivera", email: "alex@example.com" },
  maya: { name: "Maya Chen", email: "maya@acme.test" },
  sam: { name: "Sam Okafor", email: "sam@northwind.example" },
  priya: { name: "Priya Patel", email: "priya@lumen.test" },
  jordan: { name: "Jordan Lee", email: "jordan@example.org" },
  noah: { name: "Noah Fischer", email: "noah@harbor.test" },
  lena: { name: "Lena Novak", email: "lena@example.net" },
  ci: { name: "Build Bot", email: "builds@ci.example" },
  cal: { name: "Calendar", email: "calendar@example.com" },
  news: { name: "The Weekly Byte", email: "digest@newsletter.example" },
  shop: { name: "Fieldnotes Supply", email: "orders@fieldnotes.test" },
  bank: { name: "Acme Bank", email: "alerts@acmebank.test" },
} satisfies Record<string, Address>;

const SEEDS: Seed[] = [
  { id: "launch", from: P.maya, subject: "Launch checklist for Thursday", ago: 12, unread: true, starred: true, labels: ["work"],
    body: "Hi!\n\nHere's where we landed for Thursday's launch:\n\n1. Release notes — final draft is in the shared folder.\n2. Status page — scheduled for 9:00.\n3. Rollback plan — Sam owns it, dry run tomorrow.\n\nCan you give the notes one last read before noon?\n\nThanks,\nMaya",
    attachments: [{ filename: "release-notes.pdf", mime: "application/pdf", bytes: 248_000 }] },
  { id: "design", from: P.priya, subject: "New sidebar icons ✨", ago: 47, unread: true, labels: ["design"],
    body: "Pushed the refreshed icon set — 1.5px strokes, optically aligned at 16 and 20pt. Dark mode got its own tuned greys so nothing glows.\n\nLet me know if the archive glyph reads clearly at small sizes.\n\n— Priya" },
  { id: "ci", from: P.ci, subject: "✅ main passed in 2m 14s", ago: 95, category: "updates", plusTag: "ops",
    body: "Pipeline #4821 passed on main.\n\nlint ✓  typecheck ✓  unit (312) ✓  e2e (48) ✓\n\nBundle: 41.2 kB gzip (−0.8 kB)" },
  { id: "dinner", from: P.alex, subject: "Dinner Saturday?", ago: 180, unread: true,
    body: "There's a new ramen place near the park. 7:30 work for you? I can book for four.\n\nAlex",
    reply: { body: "7:30 is perfect — count me in!", ago: 150 } },
  { id: "offsite", from: P.sam, subject: "Offsite agenda (draft)", ago: 60 * 7, labels: ["work"],
    body: "Rough agenda for the offsite:\n\n• Morning: roadmap review\n• Lunch\n• Afternoon: hack session + demos\n\nOpen to swapping the order if folks prefer demos first.\n\nSam" },
  { id: "invite", from: P.cal, subject: "Invitation: Design review @ Tue 10:00", ago: 60 * 20, category: "updates",
    body: "Design review\nTuesday 10:00 – 10:45\nRoom: Juniper / video link in the calendar invite\n\nOrganizer: Priya Patel" },
  { id: "news", from: P.news, subject: "Issue #128: Fast UIs are a feature", ago: 60 * 26, category: "promotions",
    body: "This week: why perceived latency matters more than raw throughput, a tour of list virtualization, and five keyboard-first apps worth studying.\n\nRead time: 6 minutes.",
    html: `<div style="max-width:600px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#141416">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
        <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAG40lEQVR4AQHYBif5AOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0EAOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBOhdBADoXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQToXQQA6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0E6F0Ep2HkX2aBc/UAAAAASUVORK5CYII=" width="24" height="24" alt="Weekly Byte badge" style="border-radius:6px" />
        <strong style="font-size:15px">The Weekly Byte · Issue #128</strong>
      </div>
      <img src="https://picsum.photos/id/180/600/240" width="600" height="240" alt="Workspace desk hero" style="width:100%;height:auto;border-radius:10px;margin-bottom:14px" />
      <h2 style="margin:0 0 8px;font-size:20px">Fast UIs are a feature</h2>
      <p style="margin:0 0 12px;color:#3f3f46;line-height:1.55">This week: why perceived latency matters more than raw throughput, a tour of list virtualization, and five keyboard-first apps worth studying.</p>
      <p style="margin:0"><a href="https://example.com/weekly-byte-128" style="display:inline-block;padding:8px 14px;background:#e85d04;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600">Read issue (6 min)</a></p>
    </div>` },
  { id: "order", from: P.shop, subject: "Your order has shipped", ago: 60 * 30, category: "updates", plusTag: "billing",
    body: "Good news — order FS-20931 is on its way.\n\n2× Dot-grid notebook\n1× Brass pen clip\n\nEstimated delivery: Friday." },
  { id: "photos", from: P.lena, subject: "Photos from the trail", ago: 60 * 50, starred: true,
    body: "Finally sorted the photos from the hike. The ridge shots at golden hour came out great. Sharing the album link in a separate message.\n\nLena",
    attachments: [{ filename: "ridge.jpg", mime: "image/jpeg", bytes: 1_840_000 }] },
  { id: "contract", from: P.noah, subject: "Re: Contract renewal", ago: 60 * 72, labels: ["work"],
    body: "Thanks for the quick turnaround. Legal signed off on the updated terms; I'll send the countersigned copy by end of week.\n\nBest,\nNoah" },
  { id: "book", from: P.jordan, subject: "Book club: next pick", ago: 60 * 96, plusTag: "books",
    body: "Votes are in — next month we're reading a sci-fi classic. Meeting at the usual café, first Sunday.\n\nJordan" },
  { id: "bank", from: P.bank, subject: "Your monthly statement is ready", ago: 60 * 120, category: "updates", plusTag: "billing", location: "archive",
    body: "Your statement for last month is now available in online banking. This is an automated message from a fictional bank." },
  { id: "spam", from: { name: "Prize Desk", email: "winner@lottery.invalid" }, subject: "You've WON!!!", ago: 60 * 30, location: "spam",
    body: "Claim your prize now. (This is sample spam in Demo Mode.)" },
];

function isoAgo(min: number, now: number): string {
  return new Date(now - min * 60_000).toISOString();
}

function msg(id: string, from: Address, to: Address, subject: string, body: string, date: string, outbound = false): Message {
  return {
    id, messageId: `<${id}@demo.example>`, inReplyTo: null, references: [], deliveredTo: ME.email, account: "primary",
    from, to: [to], cc: [], bcc: [], subject, body, date, attachments: [], direction: outbound ? "outbound" : "inbound",
  };
}

export function demoMailbox(now = Date.now()): MailData {
  const threads: Thread[] = SEEDS.map((s) => {
    const first = msg(`msg_${s.id}`, s.from, ME, s.subject, s.body, isoAgo(s.ago, now));
    if (s.html) first.html = s.html;
    first.attachments = (s.attachments ?? []).map((a, i) => ({ ...a, id: `att_${s.id}_${i}`, path: `demo/${a.filename}` }));
    const messages = [first];
    if (s.reply) {
      messages.push(msg(`msg_${s.id}_r`, ME, s.from, "Re: " + s.subject, s.reply.body + "\n\n> " + s.body.split("\n")[0], isoAgo(s.reply.ago, now), true));
    }
    return {
      id: `thr_${s.id}`, subject: s.subject, category: s.category ?? "primary", location: s.location ?? "inbox",
      labels: s.labels ?? [], plusTag: s.plusTag ?? null, starred: !!s.starred, important: false, unread: !!s.unread,
      muted: false, snoozeUntil: null, messages, draft: null,
    };
  });
  return {
    threads,
    labels: [
      { id: "work", name: "Work", swatch: "teal" },
      { id: "design", name: "Design", swatch: "rose" },
    ],
    filters: [],
    settings: { displayName: ME.name, signature: "—\nYou", defaultFrom: ME.email },
    aliases: [
      { email: ME.email, tag: null, name: ME.name },
      { email: "you+ops@example.com", tag: "ops", name: "Ops" },
      { email: "you+books@example.com", tag: "books", name: "Books" },
      { email: "you+billing@example.com", tag: "billing", name: "Billing" },
    ],
    gmail: "off",
    sample: true,
  };
}
