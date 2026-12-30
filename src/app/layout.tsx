import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "咱的里 OurVillage｜多里社區問題通報與在地生活平台",
    template: "%s｜咱的里 OurVillage",
  },
  description:
    "咱的里是台灣在地社區治理與生活互助平台，提供各里線上問題通報、公開處理進度追蹤、LINE 官方帳號推播與在地工作室商家黃頁。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#FAF8F5",
};

const FONT_SCALE_INIT_SCRIPT = `
(function() {
  try {
    var scale = window.localStorage.getItem('ourvillage-font-scale');
    if (scale === 'large' || scale === 'normal') {
      document.documentElement.setAttribute('data-font-scale', scale);
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-TW" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: FONT_SCALE_INIT_SCRIPT }}
        />
      </head>
      <body className="flex min-h-[100dvh] flex-col bg-[#FAF8F5] text-[#1F2937] antialiased">
        <AuthProvider>
          <Navbar />
          <div className="flex-1">{children}</div>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
