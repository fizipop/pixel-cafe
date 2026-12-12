import type { Metadata, Viewport } from "next";
import "@fontsource/press-start-2p/400.css";
import "@fontsource/vt323/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pixel Cafe — an anonymous pixel-art hangout",
  description:
    "Draw your own pixel character, walk into a cozy virtual cafe and hang out with strangers. No real names. No pressure.",
};

/** Fill the whole screen on iPhone/iPad (notch, Dynamic Island, home bar: the HUD pads itself with env(safe-area-inset-*)), never auto-zoom, same colour behind Safari's bars. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1f140d", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className="min-h-dvh flex flex-col" suppressHydrationWarning>{children}</body>
    </html>
  );
}
