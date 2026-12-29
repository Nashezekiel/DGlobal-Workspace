import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import dgLogo from "@/app/DGlogo.png";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "DGG Workspace",
  description: "DGG Academy staff and admin workspace",
  icons: {
    icon: dgLogo.src,
    shortcut: dgLogo.src,
    apple: dgLogo.src,
  },
};

export const viewport: Viewport = {
  themeColor: "#512d7c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
