import Link from 'next/link';
import { AudioWaveform } from 'lucide-react';

const links = [
  { href: '/', label: 'Identify' },
  { href: '/library', label: 'Library' },
  { href: '/upload', label: 'Upload' },
  { href: '/stats', label: 'Stats' },
];

export default function Nav() {
  return (
    <header className="border-b border-white/5 bg-neutral-950/70 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <AudioWaveform className="h-5 w-5 text-brand-400" />
          <span>
            SonicID<span className="text-brand-400">.</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1 text-sm text-neutral-400">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-md px-3 py-1.5 transition hover:bg-white/5 hover:text-neutral-100"
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
