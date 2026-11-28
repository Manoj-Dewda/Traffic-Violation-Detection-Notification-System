import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Sentinel: AI Traffic Violation Detection & e-Challan Platform",
    template: "%s · Sentinel",
  },
  description:
    "Edge computer vision detects traffic violations (no helmet, wrong-side driving, red-light jumps) and a cloud platform reviews them, issues e-challans and notifies vehicle owners.",
  openGraph: {
    title: "Sentinel: AI Traffic Violation Detection",
    description: "From CCTV frame to e-challan: YOLOv8 at the edge, human-in-the-loop review, automated SMS/email notifications.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0a1020",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
