import { billingConfig } from "@/lib/billing/config";
import type { Metadata } from "next";
import Site from "../components/home/Site";

export const metadata: Metadata = {
  // Brand is appended by the root layout's title template — repeating it here
  // produced "Privacy Policy — Populr — Populr".
  title: "Privacy Policy",
  description: "How Populr collects, uses and protects your data: what we store, how we use Google data, the services we rely on, how long we keep it, and your rights.",
  // Without this the root layout's canonical is inherited, pointing this page at
  // the home page and telling Google it is a duplicate not worth indexing.
  alternates: { canonical: "/privacy" },
};

export default function Privacy() {
  return (
    <Site first="paper">
    <main className="legal hm-plain">
      <h1>Privacy Policy</h1>
      <div className="updated">Last updated: 2 January 2027</div>

      <p>
        This Privacy Policy explains how Populr (&quot;Populr&quot;, &quot;we&quot;, &quot;us&quot;) collects, uses, and protects
        information when you use our website and application (the &quot;Service&quot;). By using the Service you agree to
        this policy.
      </p>

      <h2>1. Information we collect</h2>
      <ul>
        <li><strong>Account information</strong> — your email address, a securely hashed version of your password, when you last opened Populr, and the site or advert that first brought you here. We use the last two to see whether Populr is useful and which of our posts work.</li>
        <li><strong>Usage data</strong> — the website URLs you ask us to analyze, the marketing content generated for you, chat messages you send to the AI CMO, and your workspace state.</li>
        <li><strong>Google Search Console data</strong> — only if you choose to connect it: read-only access to your Search Console metrics (impressions, clicks, click-through rate, average position, and top queries) and the list of sites you have verified.</li>
        <li><strong>Creator listings</strong> — only if you join at /creators: your name, email, profile link, city, languages, what you film and what you charge. Once approved, businesses using Populr can see all of it except your email. Ask us at any time and we delete it.</li>
        <li><strong>Businesses you write to</strong> — only if you use cold email: for each one, its name, web address, the email address it publishes on its own site, the emails written to it, and whether you say it answered. Only you can see your list. The emails go out from your own mailbox, and only the ones you start. If your business is on someone&apos;s list and you want it removed, write to us and we remove it.</li>
        <li><strong>Your mailbox</strong> — only if you connect one for cold email: your address, which company runs it, and the password it gave you for apps, kept encrypted. We use it to send the emails you start, and never to read your mail. We delete it when you disconnect.</li>
        <li><strong>Your posting accounts</strong> — only if you connect them (LinkedIn, X, Instagram, Facebook or Threads): your account&apos;s name and id there, and the access it gave us, kept encrypted. We use it to send the posts you approve.</li>
        <li><strong>Slack</strong> — only if you add Populr to it: your Slack id, your workspace&apos;s name, the access Slack gave us, kept encrypted, and the posts written for you there. In a direct message with Populr we read the last few messages to follow what you mean, and don&apos;t store them. We can&apos;t read your channels, only messages that mention Populr. Disconnecting deletes all of it.</li>
        <li><strong>AI report requests</strong> — only if you ask for one at /ai-report: your email, your website and the rivals you name. We use them to make your report and answer you. The questions we ask the AIs name your industry and sometimes a rival, never you. Ask us at any time and we delete it.</li>
        <li><strong>The Mac app list</strong> — only if you leave your email address at /mac: we use it to tell you when the app can be downloaded. Ask us at any time and we delete it. The app itself sends us nothing.</li>
        <li><strong>Technical data</strong> — standard request and log information needed to operate and secure the Service.</li>
      </ul>

      <h2>2. How we use information</h2>
      <ul>
        <li>To provide the Service — analyze the sites you submit, generate marketing recommendations and drafts, and display your analytics.</li>
        <li>To create and secure your account and keep you signed in.</li>
        <li>To operate, maintain, and improve the Service.</li>
        <li>
          To improve recommendations for all customers using <strong>aggregated, de-identified</strong> usage and
          outcome data (e.g. which categories of recommendations were acted on and how metrics changed afterwards) —
          never your name, email, content, or anything that identifies you or your business.
        </li>
      </ul>

      <h2>3. Google API Services User Data</h2>
      <p>
        Populr&apos;s use and transfer of information received from Google APIs adheres to the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. Specifically:
      </p>
      <ul>
        <li>We access your Google Search Console data solely to display your search-performance analytics inside the app, at your request.</li>
        <li>We do <strong>not</strong> sell this data, use it for advertising, or use it to train generalized AI/ML models.</li>
        <li>We do <strong>not</strong> transfer this data to others except as necessary to provide the feature, comply with the law, or with your explicit consent.</li>
        <li>Your Google Search Console data is <strong>not</strong> sent to our third-party AI providers.</li>
        <li>You can revoke our access at any time by disconnecting Search Console in your account settings, or via your{" "}
          <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">Google Account permissions</a>.
        </li>
      </ul>

      <h2>4. Third-party services</h2>
      <p>We rely on a small number of processors to run the Service:</p>
      <ul>
        <li><strong>AI providers (Groq, Sarvam AI, Google Gemini, and optionally OpenAI)</strong> — the site content and prompts you submit are sent to these providers to generate analysis and drafts.</li>
        <li><strong>Your own OpenAI or Claude account</strong>, only if you connect its key — what you ask for, and the site content it needs, go to that company under your agreement with it. We keep the key encrypted, show only its last four characters, and delete it when you remove it.</li>
        <li><strong>Your own WordPress site</strong>, only if you connect it — the articles you choose to send go there as drafts. We keep the password it made for us encrypted, never show it again, and delete it when you disconnect.</li>
        <li><strong>LinkedIn, X and Meta</strong> (Instagram, Facebook and Threads), only if you connect them — each receives the words and pictures of the posts you approve for it.</li>
        <li><strong>Slack</strong>, only if you add Populr to it — what Populr writes for you there is shown in your workspace.</li>
        <li><strong>Neon</strong> — our database, where your account and workspace data are stored.</li>
        <li><strong>Vercel</strong> — application hosting.</li>
        <li><strong>Google</strong> — Search Console data, only if you connect it, and YouTube, which receives what you type when you search it for creators.</li>
        <li><strong>Brave Search</strong> — receives the kind of business and the place you type when you ask Populr to find businesses to write to. Nothing about you.</li>
        <li><strong>BytePlus</strong> — makes AI videos. It receives the shots you approve and your product&apos;s name and description, only when you ask for a video.</li>
        <li><strong>{billingConfig().provider === "dodo" ? "Dodo Payments" : "Polar"}</strong> — takes payments, if you subscribe. We never see your card.</li>
      </ul>

      <h2>5. Data retention &amp; deletion</h2>
      <p>
        We keep your data while your account is active. You can disconnect Search Console at any time, which deletes the
        stored access tokens. To delete your account and associated data, contact us at the address below.
      </p>

      <h2>6. Security</h2>
      <p>
        To apply the free limit for visitors without an account, we set a cookie holding a random id and store a one-way
        hash of the network address, kept for about two months. Neither is used for anything else.
        On your first visit we also note, in a cookie kept for 30 days, the channel that brought you — a campaign tag
        in the link or the site you came from, and the kind of page you landed on. It holds no identifier. For that
        first visit, and when you start with your site, run a free check, have something written or sign up, we add one to
        that channel&apos;s daily count, and nothing about you is stored.
        Passwords are hashed with bcrypt, sessions are signed and stored in secure HTTP-only cookies, connections use
        HTTPS, and access tokens are stored in our database. No system is perfectly secure, but we take reasonable
        measures to protect your data.
      </p>

      <h2>7. Your rights</h2>
      <p>
        You may request access to, correction of, or deletion of your personal data, and you may disconnect any
        integration at any time. Contact us to exercise these rights.
      </p>

      <h2>8. Children</h2>
      <p>The Service is not directed to children under 16, and we do not knowingly collect their data.</p>

      <h2>9. Changes</h2>
      <p>We may update this policy; material changes will be reflected by the &quot;Last updated&quot; date above.</p>

      <h2>10. Contact</h2>
      <p>Questions about this policy? Email <a href="mailto:team@trypopulr.in">team@trypopulr.in</a>.</p>
    </main>
    </Site>
  );
}
