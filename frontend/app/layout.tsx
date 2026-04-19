import type { Metadata } from 'next';
import Nav from '@/components/Nav';
import './globals.css';

export const metadata: Metadata = {
  title: 'SonicID — Audio Fingerprinting',
  description: 'Shazam-style music identification built from scratch.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-neutral-950 text-neutral-100 font-sans antialiased">
        <Nav />
        <main className="mx-auto max-w-5xl px-6 pb-24 pt-8">{children}</main>
      </body>
    </html>
  );
}
