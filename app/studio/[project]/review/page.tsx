import Link from "next/link";

/** Review (NOK-395 builds it). Until then, agent results land in Settings › Connections. */
export default function StudioReviewPage() {
  return (
    <div className="p-5">
      <h1 className="text-xl font-bold">Review</h1>
      <p className="mt-2 text-sm text-ink-dim">
        Reviewing AI results here comes with NOK-395. For now they wait in <Link href="/settings?section=connections" className="text-accent underline">Settings › Connections</Link>.
      </p>
    </div>
  );
}
