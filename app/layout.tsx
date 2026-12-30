import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { DesktopMenu } from "@/components/DesktopMenu";
import { PageMemory } from "@/components/PageMemory";
import { AgentBridge } from "@/components/home/AgentBridge";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Atelier — free browser studio",
  description:
    "A free, browser-first studio. Layers, move, resize, blend modes and export — no install, your images never leave your device.",
  keywords: ["photo editor", "free photo editor", "image editor", "layers", "browser editor", "Atelier"],
  applicationName: "Atelier",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Atelier" },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#101216",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans">
        {children}
        <PageMemory />
        <AgentBridge />
        <DesktopMenu />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
