import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MedCore — Textbook-First Intelligent MBBS Pharmacology System',
  description:
    'Source-grounded MBBS pharmacology learning platform with PDF/OCR textbook ingestion, AI Textbook Tutor, flashcards, MCQs, active recall, and 3D clinic simulation.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased bg-slate-950 text-slate-100 overflow-hidden">
        {children}
      </body>
    </html>
  );
}
