import "@fontsource-variable/anek-latin/index.css";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Order food by asking for it. Genie knows your diet, allergies and budget."
};

export const viewport: Viewport = { themeColor: "#3a1a4d" };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-IN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
