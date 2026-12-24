import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SurSathi — Nepali Karaoke",
  description: "Sing your heart out. A home for Nepali music lovers.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
