/**
 * Every email Velosiren sends. Written in the voice of the app: warm and plain, numbers instead of vague warnings, no hype.
 * The first four are about security and are always sent. The rest are about learning, and each can be switched off.
 */
import { unsubToken, type Category } from "../tokens.ts";
import { local } from "../time.ts";
import type { Block } from "./blocks.ts";
import { render } from "./layout.ts";

export type Mail =
  | { kind: "code"; code: string; minutes: number }
  | { kind: "welcome"; name: string; solved: number; total: number; next?: Next }
  | { kind: "new-device"; name: string; device: string; country?: string; at: number; tz: string; secure: string }
  | { kind: "email-code"; name: string; code: string; minutes: number }
  | { kind: "email-changed"; name: string; newEmail: string; undo: string }
  | { kind: "signed-out-everywhere"; name: string }
  | { kind: "account-deleted" }
  | { kind: "reminder"; name: string; due: number; next?: Next; streak: number; goal: number; solved: number; total: number; hour: number; minute: number; days: number[] }
  | { kind: "weekly"; name: string; days: { label: string; n: number }[]; week: number; active: number; streak: number; solved: number; total: number; strong: number; skills: number; due: number; next?: Next }
  | { kind: "milestone"; name: string; solved: number; total: number; stage?: string; next?: Next }
  | { kind: "comeback"; name: string; step: 1 | 2; away: number; solved: number; total: number; due: number; next?: Next };

export interface Next { id: string; title: string }
export type Kind = Mail["kind"];
export interface Setup { site: string; api: string; key: string; accountId?: string }
export interface Made { subject: string; preheader: string; html: string; text: string; category: Category | "security"; headers: Record<string, string> }

const SECURITY: Kind[] = ["code", "new-device", "email-code", "email-changed", "signed-out-everywhere", "account-deleted", "welcome"];
const CATEGORY: Partial<Record<Kind, Category>> = { reminder: "reminders", weekly: "weekly", milestone: "milestones", comeback: "comeback" };

/** Whether this kind is a learning email: one that can be switched off, and carries an unsubscribe link. */
export const isLearning = (kind: Kind): boolean => !SECURITY.includes(kind);
export const categoryOf = (kind: Kind): Category | undefined => CATEGORY[kind];

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const hi = (name: string) => (name ? `Hi ${name},` : "Hi,");
const DAY = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const clock = (h: number, m: number) => `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
const dayList = (days: number[]) => (days.length === 7 ? "every day" : days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d)) ? "on weekdays" : `on ${days.map((d) => DAY[d]).join(", ")}`);
const when = (at: number, tz: string) => {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }).format(new Date(at)); } catch { return new Date(at).toUTCString(); }
};
const country = (code?: string) => {
  if (!code || code === "XX" || code === "T1") return "";
  try { return new Intl.DisplayNames("en", { type: "region" }).of(code) ?? ""; } catch { return ""; }
};

export async function compose(m: Mail, s: Setup): Promise<Made> {
  const { site, api } = s;
  const go = (n?: Next, label = "Continue") => (n ? ({ t: "button", label: `${label}: ${n.title}`, href: `${site}/#/m/${n.id}` } as Block) : ({ t: "button", label: "Open Velosiren", href: site } as Block));
  const account = `${site}/#/account`;
  const security = (reason: string) => ({ reason, links: [] as { label: string; href: string }[] });
  let subject: string, preheader: string, blocks: Block[], footer: { reason: string; links: { label: string; href: string }[] };
  let category: Made["category"] = "security";
  const headers: Record<string, string> = {};

  switch (m.kind) {
    case "code":
      subject = `Your Velosiren code is ${m.code}`;
      preheader = `Type ${m.code} into Velosiren within ${m.minutes} minutes.`;
      blocks = [
        { t: "h1", text: "Your sign-in code" },
        { t: "code", text: m.code },
        { t: "p", text: `Type it into Velosiren within **${m.minutes} minutes**. Your progress will then follow you to any phone or laptop you sign in on.` },
        { t: "p", muted: true, text: "If you did not ask for this, you can ignore it. Nobody can sign in without the code, and nothing changes." },
      ];
      footer = security("You are getting this because this address was entered at velosiren.fyi.");
      break;

    case "welcome":
      subject = `Welcome to Velosiren${m.name ? `, ${m.name}` : ""}`;
      preheader = "Your place is saved. Here is how to make the most of it.";
      blocks = [
        { t: "h1", text: m.name ? `Welcome, ${m.name}` : "Welcome to Velosiren" },
        { t: "p", text: "Your place is saved. Whatever you solve on one device shows up on every other device you sign in on, and nothing you have solved is ever lost by signing in." },
        { t: "bar", label: "Your progress", value: m.solved, of: m.total },
        { t: "steps", items: [
          { title: "Pick up where you left off", text: "Missions are short: a story, a goal and a query to write on real PostgreSQL." },
          { title: "Choose how you like to learn", text: "Set a daily goal, whether the short lesson opens first, and a quiet reminder time, all on your account page." },
          { title: "Come back to ideas before they fade", text: "Each SQL idea becomes a butterfly that fades if you leave it. A short recall after a gap makes it last." },
        ] },
        go(m.next, m.solved ? "Continue" : "Start"),
        { t: "button", label: "Set up your account", href: account, tone: "honey" },
      ];
      footer = security("You are getting this because you signed in to Velosiren for the first time.");
      break;

    case "new-device": {
      const where = country(m.country);
      subject = "New sign-in to your Velosiren account";
      preheader = `${m.device}${where ? `, ${where}` : ""}. If this was you, there is nothing to do.`;
      blocks = [
        { t: "h1", text: "New sign-in to your account" },
        { t: "p", text: m.name ? `${hi(m.name)} your account was just signed in to from a device we have not seen before.` : "Your account was just signed in to from a device we have not seen before." },
        { t: "stats", items: [{ n: m.device, label: "Device" }, ...(where ? [{ n: where, label: "Country" }] : [])] },
        { t: "p", muted: true, text: when(m.at, m.tz) },
        { t: "p", text: "If this was you, there is nothing to do." },
        { t: "note", text: "If it was not you, sign out everywhere now. Then sign in again with a new code, and the other device is gone." },
        { t: "button", label: "Sign out everywhere", href: `${api}/v1/secure?t=${encodeURIComponent(m.secure)}`, tone: "honey" },
      ];
      footer = security("You are getting this because someone signed in to your Velosiren account. This email is always sent for a new device.");
      break;
    }

    case "email-code":
      subject = `Your Velosiren code is ${m.code}`;
      preheader = `Confirm this address with ${m.code}.`;
      blocks = [
        { t: "h1", text: "Confirm your new email address" },
        { t: "p", text: m.name ? `${hi(m.name)} type this code into Velosiren to make this the address for your account.` : "Type this code into Velosiren to make this the address for your account." },
        { t: "code", text: m.code },
        { t: "p", text: `It works for **${m.minutes} minutes**. Until you use it, your account keeps its current address.` },
        { t: "p", muted: true, text: "If you did not ask to use this address, ignore this email and nothing will change." },
      ];
      footer = security("You are getting this because someone asked to use this address for a Velosiren account.");
      break;

    case "email-changed":
      subject = "The email on your Velosiren account was changed";
      preheader = `It is now ${m.newEmail}. You can undo it for 7 days.`;
      blocks = [
        { t: "h1", text: "Your account email was changed" },
        { t: "p", text: `${m.name ? `${hi(m.name)} the` : "The"} address for your Velosiren account is now **${m.newEmail}**. Sign-in codes will go there from now on.` },
        { t: "p", text: "If you made this change, there is nothing to do." },
        { t: "note", text: "If you did not, undo it now. This puts this address back and signs out every device, and you have 7 days." },
        { t: "button", label: "Undo this change", href: `${api}/v1/revert?t=${encodeURIComponent(m.undo)}`, tone: "honey" },
      ];
      footer = security("You are getting this at the old address because it was the one on the account. This email is always sent.");
      break;

    case "signed-out-everywhere":
      subject = "You were signed out of Velosiren everywhere";
      preheader = "Every phone and laptop is signed out. Your progress is saved.";
      blocks = [
        { t: "h1", text: "Signed out everywhere" },
        { t: "p", text: `${m.name ? `${hi(m.name)} every` : "Every"} device that was signed in to your Velosiren account has been signed out. Your progress is still saved, and signing in with a new code brings it back.` },
        { t: "p", muted: true, text: "If you did this yourself, there is nothing more to do. If you did not, sign in and look at your devices on the account page." },
        { t: "button", label: "Open your account", href: account },
      ];
      footer = security("You are getting this because your devices were signed out. This email is always sent.");
      break;

    case "account-deleted":
      subject = "Your Velosiren account was deleted";
      preheader = "Your email address, devices and saved progress are gone.";
      blocks = [
        { t: "h1", text: "Your account was deleted" },
        { t: "p", text: "We removed your email address, your signed-in devices, your preferences and your saved progress from our server. We will not email you again." },
        { t: "p", text: "Progress on the devices you used stays on them, and Velosiren still works there without an account." },
        { t: "p", muted: true, text: "If you did not delete your account, reply to this email within 7 days. We cannot restore it, but we will look into how it happened." },
      ];
      footer = security("This is the last email we will send to this address.");
      break;

    case "reminder": {
      const tail = m.due > 0 ? `${plural(m.due, "SQL idea")} ${m.due === 1 ? "is" : "are"} fading` : "";
      subject = m.due > 0 ? `${tail}` : m.next ? `Today's mission: ${m.next.title}` : "A short mission is waiting";
      preheader = m.due > 0 ? "A few minutes of recall now makes them last." : "A few minutes is enough. Your streak and your butterflies are waiting.";
      blocks = [
        { t: "h1", text: m.due > 0 ? `${plural(m.due, "idea")} to bring back` : "Ready for a short one?" },
        { t: "p", text: m.due > 0 ? `${hi(m.name)} **${plural(m.due, "SQL idea")}** you learned ${m.due === 1 ? "is" : "are"} due for a recall. Practising after a gap is what makes an idea stay, and a round takes a few minutes.` : `${hi(m.name)} your goal is **${plural(m.goal, "mission")} a day**. Here is where to pick up.` },
        { t: "stats", items: [
          ...(m.streak > 0 ? [{ n: String(m.streak), label: m.streak === 1 ? "day streak" : "day streak" }] : []),
          { n: `${m.solved}/${m.total}`, label: "missions solved" },
          { n: String(m.goal), label: "a day, your goal" },
        ] },
        m.due > 0 ? { t: "button", label: "Play a round", href: `${site}/#/round` } : go(m.next, "Next"),
        ...(m.due > 0 && m.next ? [{ t: "p", muted: true, text: `Or carry on with **${m.next.title}**.` } as Block] : []),
      ];
      footer = { reason: `You asked for a reminder at ${clock(m.hour, m.minute)} ${dayList(m.days)}. We skip it on days you have already practised.`, links: [] };
      category = "reminders";
      break;
    }

    case "weekly":
      subject = m.week > 0 ? `Your week on Velosiren: ${plural(m.week, "mission")}` : "Your week on Velosiren";
      preheader = m.week > 0 ? `${plural(m.active, "day")} of practice and a ${m.streak}-day streak.` : "A quiet week. Here is where you are and what is next.";
      blocks = [
        { t: "h1", text: m.week > 0 ? "Your week in SQL" : "A quiet week" },
        { t: "p", text: m.week > 0 ? `${hi(m.name)} you solved **${plural(m.week, "mission")}** on **${plural(m.active, "day")}** this week.` : `${hi(m.name)} you did not solve a mission this week, and that is fine. Everything is saved, and a short one is a good way back.` },
        { t: "week", days: m.days },
        { t: "stats", items: [{ n: String(m.streak), label: "day streak" }, { n: String(m.strong), label: `strong of ${m.skills} ideas` }, { n: `${m.solved}/${m.total}`, label: "missions solved" }] },
        { t: "bar", label: "The whole course", value: m.solved, of: m.total },
        ...(m.due > 0 ? [{ t: "note", text: `**${plural(m.due, "idea")}** ${m.due === 1 ? "is" : "are"} fading. A round of recall takes a few minutes.` } as Block] : []),
        go(m.next, "Next"),
      ];
      footer = { reason: "You get this summary on Sunday evenings.", links: [] };
      category = "weekly";
      break;

    case "milestone":
      subject = m.stage ? `You finished ${m.stage}` : `${plural(m.solved, "mission")} solved`;
      preheader = m.stage ? `${m.solved} of ${m.total} missions done.` : "Every one was a real query on real PostgreSQL.";
      blocks = [
        { t: "h1", text: m.stage ? `You finished ${m.stage}` : `${m.solved} missions solved` },
        { t: "p", text: m.stage ? `${hi(m.name)} that is a whole stage done, with the challenge at the end solved.` : `${hi(m.name)} each one was a real query on real PostgreSQL, written by you.` },
        { t: "bar", label: "The whole course", value: m.solved, of: m.total },
        go(m.next, "Next"),
      ];
      footer = { reason: "You get a note when you finish a stage or pass a round number of missions.", links: [] };
      category = "milestones";
      break;

    case "comeback":
      subject = m.step === 1 ? "Where you left off on Velosiren" : "One last note from Velosiren";
      preheader = m.step === 1 ? `${plural(m.solved, "mission")} saved. Nothing is lost.` : "We will stop emailing you about this. Your progress stays saved.";
      blocks = m.step === 1 ? [
        { t: "h1", text: "Your place is saved" },
        { t: "p", text: `${hi(m.name)} it has been ${plural(m.away, "day")}. **${plural(m.solved, "mission")}** ${m.solved === 1 ? "is" : "are"} saved${m.due > 0 ? `, and **${plural(m.due, "idea")}** ${m.due === 1 ? "is" : "are"} ready for a quick recall` : ""}. Nothing is lost by taking a break.` },
        go(m.next, "Pick up"),
      ] : [
        { t: "h1", text: "We will stop here" },
        { t: "p", text: `${hi(m.name)} this is the last email we will send about coming back. Your **${plural(m.solved, "mission")}** stay saved, and Velosiren is here whenever you want it.` },
        go(m.next, "Come back to"),
        { t: "p", muted: true, text: "If you would rather hear from us at a gentler pace, you can change when we email you on your account page." },
      ];
      footer = { reason: m.step === 1 ? "You get at most two notes like this after a break, and then none until you come back." : "This is the last of these until you come back.", links: [] };
      category = "comeback";
      break;
  }

  const learning = isLearning(m.kind);
  if (learning && s.accountId) {
    const cat = categoryOf(m.kind)!;
    const one = `${api}/v1/unsubscribe?t=${encodeURIComponent(await unsubToken(s.key, s.accountId, cat))}`;
    footer.links = [
      { label: "Change when we email you", href: account },
      { label: "Stop these emails", href: one },
      { label: "Stop all learning emails", href: `${api}/v1/unsubscribe?t=${encodeURIComponent(await unsubToken(s.key, s.accountId, "all"))}` },
    ];
    headers["List-Unsubscribe"] = `<${one}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    headers["Precedence"] = "bulk";
  } else headers["Auto-Submitted"] = "auto-generated";
  const { html, text } = render({ preheader, blocks, footer, site });
  return { subject, preheader, html, text, category, headers };
}

export { local };
