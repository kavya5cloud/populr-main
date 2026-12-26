import { isContentFormat } from "@/lib/content/compose";
import Composer from "./Composer";

// The studio opens on the thing people came to do: write something.
//
// It used to be a grid of eight category cards — a menu that led to another menu. The
// categories still exist and are still linked below the composer, but choosing one is no
// longer the price of entry.
export default async function StudioHome({ searchParams }: { searchParams: Promise<{ format?: string }> }) {
  // The launch plan links here for the pieces it doesn't write itself, already set to the right kind.
  const { format } = await searchParams;
  return (
    <section className="st-section">
      <Composer key={format} heading="What are we making?" initialFormat={isContentFormat(format) ? format : undefined} />
    </section>
  );
}
