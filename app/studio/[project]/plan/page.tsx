import Link from "next/link";

/** Plan (NOK-395 builds it). Until then, point at where planning works today. */
export default function StudioPlanPage() {
  return (
    <div className="p-5">
      <h1 className="text-xl font-bold">Plan</h1>
      <p className="mt-2 text-sm text-ink-dim">
        Planning a sprite list with AI moves here in NOK-395. For now, start a plan from <Link href="/home" className="text-accent underline">Home › New Project</Link>.
      </p>
    </div>
  );
}
