import type { Metadata, Viewport } from "next";
import { Iosevka_Charon_Mono } from "next/font/google";
import "./globals.css";
import "./sheet.css";
import "./ui/terminal.css";
import "./ui/views.css";
import "./ui/pages.css";
import "./ui/tools.css";

// Smal normskrift som på en teknisk tegning. Mål står i kursiv. Mac-appen bruger de samme filer (apple/Shared/Fonts).
const skrift = Iosevka_Charon_Mono({
  variable: "--font-tegning",
  subsets: ["latin"],
  weight: ["400", "500"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Pullback Terminal",
  description: "Swing terminal: trend pullback signals, lots and risk for the FTMO account.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#060606",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={skrift.variable}>
      <body>{children}</body>
    </html>
  );
}
