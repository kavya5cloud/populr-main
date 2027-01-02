// Who runs someone's mailbox, and how they let an app send from it. Used by the page and the server.
//
// It is the owner's own mailbox and their own address. A Gmail login can't be used for this:
// Google's rules don't let an app send unsolicited business mail with the access it gives. An
// app password is the ordinary way a mail program sends, and the owner can take it back any time.

export const PROVIDER_IDS = ["google", "zoho", "titan", "hostinger", "godaddy", "namecheap", "fastmail", "icloud", "yahoo", "microsoft", "other"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type Provider = {
  name: string;
  /** Where mail is handed in. Tried in order. {r} is the region, read from where their mail arrives. */
  hosts: string[]; port: 465 | 587;
  /** What they type: a password made for one app, or the mailbox's own. */
  password: "app" | "own";
  /** What to do, in order. */
  how: string[];
  link?: string;
  /** It can't be done there, and why. */
  not?: string;
};

export const PROVIDERS: Record<ProviderId, Provider> = {
  google: { name: "Google", hosts: ["smtp.gmail.com"], port: 465, password: "app", link: "https://myaccount.google.com/apppasswords", how: ["Open Google's app passwords page. It asks for 2-Step Verification first if that is off.", "Type Populr as the name and press Create.", "Copy the 16 letters it shows and paste them here."] },
  zoho: { name: "Zoho", hosts: ["smtppro.zoho.{r}", "smtp.zoho.{r}"], port: 465, password: "app", link: "https://accounts.zoho.com/home#security/app_password", how: ["Open Security in your Zoho account, then App Passwords.", "Press Generate New Password and name it Populr.", "Copy it and paste it here."] },
  titan: { name: "Titan", hosts: ["smtp.titan.email"], port: 465, password: "own", how: ["In Titan, open Settings, then Third-party apps, and switch it on.", "Type the password of your mailbox here."] },
  hostinger: { name: "Hostinger", hosts: ["smtp.hostinger.com"], port: 465, password: "own", how: ["Type the password of your mailbox here. It's the one you read your mail with, not the one for Hostinger itself."] },
  godaddy: { name: "GoDaddy", hosts: ["smtpout.secureserver.net"], port: 465, password: "own", how: ["Type the password of your mailbox here."] },
  namecheap: { name: "Namecheap Private Email", hosts: ["mail.privateemail.com"], port: 465, password: "own", how: ["Type the password of your mailbox here."] },
  fastmail: { name: "Fastmail", hosts: ["smtp.fastmail.com"], port: 465, password: "app", link: "https://app.fastmail.com/settings/security", how: ["Open Privacy & Security in Fastmail's settings, then app passwords.", "Make one for Populr that can send mail.", "Copy it and paste it here."] },
  icloud: { name: "iCloud", hosts: ["smtp.mail.me.com"], port: 587, password: "app", link: "https://account.apple.com/account/manage", how: ["Open your Apple account, then App-Specific Passwords.", "Make one and name it Populr.", "Copy it and paste it here."] },
  yahoo: { name: "Yahoo", hosts: ["smtp.mail.yahoo.com"], port: 465, password: "app", link: "https://login.yahoo.com/account/security", how: ["Open Security in your Yahoo account, then app passwords.", "Make one and name it Populr.", "Copy it and paste it here."] },
  microsoft: { name: "Microsoft", hosts: [], port: 587, password: "app", how: [], not: "Microsoft doesn't let other apps send with a password. Your emails open in Outlook instead, written and addressed, and you press send there." },
  other: { name: "Somewhere else", hosts: [], port: 465, password: "own", how: ["Look for SMTP or outgoing mail in your email company's help pages. It gives the server's name.", "Type the password of your mailbox, or an app password if they ask for one."] },
};

const ARRIVES: [RegExp, ProviderId][] = [
  [/(?:^|\.)google(?:mail)?\.com$/, "google"], [/(?:^|\.)zoho(?:mail)?\.[a-z.]+$/, "zoho"], [/(?:^|\.)titan\.email$/, "titan"], [/(?:^|\.)hostinger\.[a-z]+$/, "hostinger"],
  [/(?:^|\.)secureserver\.net$/, "godaddy"], [/(?:^|\.)privateemail\.com$/, "namecheap"], [/(?:^|\.)messagingengine\.com$/, "fastmail"], [/(?:^|\.)icloud\.com$/, "icloud"],
  [/(?:^|\.)yahoodns\.net$/, "yahoo"], [/(?:^|\.)outlook\.com$|(?:^|\.)mx\.microsoft$/, "microsoft"],
];
/** From where their mail arrives, which says who runs the mailbox whatever the address looks like. */
export function runBy(exchanges: string[]): { provider: ProviderId; region: string } {
  for (const raw of exchanges) {
    const x = raw.toLowerCase().replace(/\.$/, ""), hit = ARRIVES.find(([re]) => re.test(x));
    if (hit) return { provider: hit[1], region: hit[1] === "zoho" ? x.match(/zoho(?:mail)?\.([a-z.]+)$/)?.[1] ?? "com" : "" };
  }
  return { provider: "other", region: "" };
}
/** What the page is told about a connected mailbox. Never the password. */
export type Mailbox = { email: string; provider: ProviderId; since: number };
