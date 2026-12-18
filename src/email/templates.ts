/**
 * Every email Velosiren sends, written as a short letter from Victor: warm and plain, numbers instead of vague warnings, no hype.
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
  const go = (n: Next | undefined, art: "start" | "continue" | "next" | "pickup" | "back"): Block[] => {
    const label = { start: "Start", continue: "Continue", next: "Next", pickup: "Pick up", back: "Come back" }[art];
    return n ? [{ t: "p", text: `${label === "Start" ? "Start with" : label === "Continue" ? "Continue with" : label === "Next" ? "Next up is" : label === "Pick up" ? "Pick up with" : "Come back to"} **${n.title}**.` }, { t: "button", art: `b-${art}`, label, href: `${site}/#/m/${n.id}` }] : [{ t: "button", art: "b-open", label: "Open Velosiren", href: site }];
  };
  const account = `${site}/#/account`;
  let subject: string, preheader: string, blocks: Block[];
  let ps: { text: string; links: { label: string; href: string }[] } | undefined;
  let category: Made["category"] = "security";
  const headers: Record<string, string> = {};

  switch (m.kind) {
    case "code":
      subject = `Your Velosiren code is ${m.code}`;
      preheader = `Type ${m.code} into Velosiren within ${m.minutes} minutes.`;
      blocks = [
        { t: "h1", art: "h-code", text: "Your sign-in code" },
        { t: "code", text: m.code },
        { t: "p", text: `Type it into Velosiren within **${m.minutes} minutes** and your progress will follow you to any phone or laptop you sign in on.` },
        { t: "p", muted: true, text: "If you did not ask for this, you can ignore this email. Nobody can sign in without the code, and nothing changes." },
      ];
      break;

    case "welcome":
      subject = `Welcome to Velosiren${m.name ? `, ${m.name}` : ""}`;
      preheader = "Your place is saved, on every device you sign in on.";
      blocks = [
        { t: "h1", art: "h-welcome", text: "Welcome to Velosiren" },
        { t: "p", text: `${m.name ? `Hi ${m.name}, ` : ""}I built Velosiren, and I am glad you are here. Your place is saved now: whatever you solve on one device is there on every other one, and signing in never loses a mission.` },
        ...(m.solved > 0 ? [{ t: "bar", label: "Your progress", value: m.solved, of: m.total } as Block] : []),
        { t: "p", text: "Every idea you learn becomes a butterfly that fades if you leave it for a while, and a short round of recall brings it back. On your account page you can set a daily goal and, if you would like one, a reminder at a time that suits you." },
        ...go(m.next, m.solved ? "continue" : "start"),
        { t: "button", art: "b-setup", label: "Set up your account", href: account },
      ];
      break;

    case "new-device": {
      const where = country(m.country);
      subject = "New sign-in to your Velosiren account";
      preheader = `${m.device}${where ? `, ${where}` : ""}. If this was you, there is nothing to do.`;
      blocks = [
        { t: "h1", art: "h-device", text: "A new sign-in to your account" },
        { t: "p", text: `${m.name ? `${hi(m.name)} your` : "Your"} account was just signed in to from a device I had not seen before:` },
        { t: "p", text: `**${m.device}**${where ? `, ${where}` : ""}, ${when(m.at, m.tz)}` },
        { t: "p", text: "If that was you, there is nothing to do. If it was not, sign out everywhere now, then sign in again with a new code, and the other device is gone." },
        { t: "button", art: "b-signout", label: "Sign out everywhere", href: `${api}/v1/secure?t=${encodeURIComponent(m.secure)}` },
      ];
      break;
    }

    case "email-code":
      subject = `Your Velosiren code is ${m.code}`;
      preheader = `Confirm this address with ${m.code}.`;
      blocks = [
        { t: "h1", art: "h-confirm", text: "Confirm your new address" },
        { t: "p", text: `${m.name ? `${hi(m.name)} type` : "Type"} this code into Velosiren to make this the address for your account.` },
        { t: "code", text: m.code },
        { t: "p", text: `It works for **${m.minutes} minutes**. Until you use it, your account keeps its current address.` },
        { t: "p", muted: true, text: "If you did not ask to use this address, ignore this email and nothing will change." },
      ];
      break;

    case "email-changed":
      subject = "The email on your Velosiren account was changed";
      preheader = `It is now ${m.newEmail}. You can undo it for 7 days.`;
      blocks = [
        { t: "h1", art: "h-changed", text: "Your account email was changed" },
        { t: "p", text: `${m.name ? `${hi(m.name)} the` : "The"} address for your Velosiren account is now **${m.newEmail}**, and sign-in codes will go there from now on. If you made this change, there is nothing to do.` },
        { t: "p", text: "If you did not, undo it now. That puts this address back and signs out every device. You have 7 days." },
        { t: "button", art: "b-undo", label: "Undo this change", href: `${api}/v1/revert?t=${encodeURIComponent(m.undo)}` },
      ];
      break;

    case "signed-out-everywhere":
      subject = "You were signed out of Velosiren everywhere";
      preheader = "Every phone and laptop is signed out. Your progress is saved.";
      blocks = [
        { t: "h1", art: "h-out", text: "Signed out everywhere" },
        { t: "p", text: `${m.name ? `${hi(m.name)} every` : "Every"} device that was signed in to your account has been signed out. Your progress is still saved, and signing in with a new code brings it back.` },
        { t: "p", muted: true, text: "If you did this yourself, there is nothing more to do. If you did not, sign in and look at your devices on the account page." },
        { t: "button", art: "b-account", label: "Open your account", href: account },
      ];
      break;

    case "account-deleted":
      subject = "Your Velosiren account was deleted";
      preheader = "Your email address, devices and saved progress are gone.";
      blocks = [
        { t: "h1", art: "h-deleted", text: "Your account was deleted" },
        { t: "p", text: "I am sorry to see you go. I have removed your email address, your signed-in devices, your preferences and your saved progress from our server, and I will not email you again." },
        { t: "p", text: "Progress on the devices you used stays on them, and Velosiren still works there without an account." },
      ];
      break;

    case "reminder": {
      subject = m.due > 0 ? `${plural(m.due, "SQL idea")} ${m.due === 1 ? "is" : "are"} fading` : m.next ? `Today's mission: ${m.next.title}` : "A short mission is waiting";
      preheader = m.due > 0 ? "A few minutes of recall now makes them last." : "A few minutes is enough.";
      const goal = `your goal is ${plural(m.goal, "mission")} a day`;
      blocks = [
        { t: "h1", art: m.due > 0 ? "h-fading" : "h-short", text: m.due > 0 ? "Ideas to bring back" : "Ready for a short one?" },
        { t: "p", text: m.due > 0 ? `${hi(m.name)} **${plural(m.due, "SQL idea")}** you learned ${m.due === 1 ? "is" : "are"} due for a recall. Practising after a gap is what makes an idea stay, and a round takes a few minutes.` : `${hi(m.name)} ${goal}, and a short mission is a good way to start.` },
        { t: "p", text: `${m.streak > 0 ? `You are on a ${m.streak}-day streak, and ` : ""}${m.streak > 0 ? goal : goal.replace(/^./, (c) => c.toUpperCase())}. You have solved ${m.solved} of ${m.total} missions.` },
        ...(m.due > 0 ? [{ t: "button", art: "b-round", label: "Play a round", href: `${site}/#/round` } as Block] : go(m.next, "next")),
        ...(m.due > 0 && m.next ? [{ t: "p", muted: true, text: `Or carry on with **${m.next.title}**.` } as Block] : []),
      ];
      ps = { text: `You asked for a reminder at ${clock(m.hour, m.minute)} ${dayList(m.days)}, and I skip it on days you have already practised.`, links: [] };
      category = "reminders";
      break;
    }

    case "weekly":
      subject = m.week > 0 ? `Your week on Velosiren: ${plural(m.week, "mission")}` : "Your week on Velosiren";
      preheader = m.week > 0 ? `${plural(m.active, "day")} of practice${m.streak > 1 ? ` and a ${m.streak}-day streak` : ""}.` : "A quiet week. Here is where you are and what is next.";
      blocks = [
        { t: "h1", art: m.week > 0 ? "h-week" : "h-quiet", text: m.week > 0 ? "Your week in SQL" : "A quiet week" },
        { t: "p", text: m.week > 0 ? `${hi(m.name)} this week you solved **${plural(m.week, "mission")}** on **${plural(m.active, "day")}**.` : `${hi(m.name)} you did not solve a mission this week, and that is fine. Everything is saved, and a short one is a good way back.` },
        { t: "week", days: m.days },
        { t: "p", text: `${m.streak > 0 ? `Your streak is ${plural(m.streak, "day")}. ` : ""}${m.skills > 0 ? `${m.strong} of your ${m.skills} ideas are strong. ` : ""}${m.due > 0 ? `${plural(m.due, "idea")} ${m.due === 1 ? "is" : "are"} fading, and a round of recall takes a few minutes.` : ""}`.trim() || "Everything is saved." },
        { t: "bar", label: "The whole course", value: m.solved, of: m.total },
        ...go(m.next, "next"),
      ];
      ps = { text: "You get this summary on Sunday evenings.", links: [] };
      category = "weekly";
      break;

    case "milestone":
      subject = m.stage ? `You finished ${m.stage}` : `${plural(m.solved, "mission")} solved`;
      preheader = m.stage ? `${m.solved} of ${m.total} missions done.` : "Every one was a real query on real PostgreSQL.";
      blocks = [
        { t: "h1", art: m.stage ? "h-stage" : "h-milestone", text: m.stage ? "You finished a stage" : "A milestone" },
        { t: "p", text: m.stage ? `${hi(m.name)} you finished **${m.stage}**, with its challenge solved. Thank you for sticking with it.` : `${hi(m.name)} you have solved **${plural(m.solved, "mission")}**. Each one was a real query on real PostgreSQL, written by you. Thank you for sticking with it.` },
        { t: "bar", label: "The whole course", value: m.solved, of: m.total },
        ...go(m.next, "next"),
      ];
      ps = { text: "You get a note when you finish a stage or pass a round number of missions.", links: [] };
      category = "milestones";
      break;

    case "comeback":
      subject = m.step === 1 ? "Where you left off on Velosiren" : "One last note from Velosiren";
      preheader = m.step === 1 ? `${plural(m.solved, "mission")} saved. Nothing is lost.` : "I will stop emailing you about this. Your progress stays saved.";
      blocks = m.step === 1 ? [
        { t: "h1", art: "h-saved", text: "Your place is saved" },
        { t: "p", text: `${hi(m.name)} it has been ${plural(m.away, "day")}. **${plural(m.solved, "mission")}** ${m.solved === 1 ? "is" : "are"} saved${m.due > 0 ? `, and **${plural(m.due, "idea")}** ${m.due === 1 ? "is" : "are"} ready for a quick recall` : ""}. Nothing is lost by taking a break.` },
        ...go(m.next, "pickup"),
      ] : [
        { t: "h1", art: "h-stop", text: "I will stop here" },
        { t: "p", text: `${hi(m.name)} this is the last email I will send about coming back. Your **${plural(m.solved, "mission")}** stay saved, and Velosiren is here whenever you want it.` },
        ...go(m.next, "back"),
        { t: "p", muted: true, text: "If you would like to hear from me at a gentler pace, you can change when I email you on your account page." },
      ];
      ps = { text: m.step === 1 ? "You get at most two notes like this after a break, and then none until you come back." : "This is the last of these until you come back.", links: [] };
      category = "comeback";
      break;
  }

  if (isLearning(m.kind) && s.accountId) {
    const cat = categoryOf(m.kind)!;
    const one = `${api}/v1/unsubscribe?t=${encodeURIComponent(await unsubToken(s.key, s.accountId, cat))}`;
    const all = `${api}/v1/unsubscribe?t=${encodeURIComponent(await unsubToken(s.key, s.accountId, "all"))}`;
    ps = { text: ps?.text ?? "", links: [{ label: "change when I email you", href: account }, { label: "stop these emails", href: one }, { label: "stop all learning emails", href: all }] };
    headers["List-Unsubscribe"] = `<${one}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    headers["Precedence"] = "bulk";
  } else headers["Auto-Submitted"] = "auto-generated";

  const { html, text } = render({ preheader, blocks, ps: isLearning(m.kind) ? ps : undefined, site });
  return { subject, preheader, html, text, category, headers };
}

export { local };
