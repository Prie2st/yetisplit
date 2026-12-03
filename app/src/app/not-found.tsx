import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" width={64} height={64} className="mx-auto mb-5 h-16 w-16" />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">This page melted</h1>
      <p className="mb-6 text-sm text-muted">The link may be wrong, or the page never existed.</p>
      <Link
        href="/"
        className="inline-flex rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800"
      >
        Back to YetiSplit
      </Link>
    </div>
  );
}
