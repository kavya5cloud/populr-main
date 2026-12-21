/** Populr's mark, without the dark tile it carries as an app icon, in the surrounding colour. */
export default function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="9 7 43 43" fill="currentColor" stroke="currentColor" strokeWidth="4.5" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M13.5 27.5 L47 12 L31.5 45.5 L28 31 Z" />
    </svg>
  );
}

/** The mark and the name together, for the product's own bars. */
export function Logo({ large }: { large?: boolean }) {
  return <span className={"logo" + (large ? " logo-lg" : "")}><Mark />Populr</span>;
}
