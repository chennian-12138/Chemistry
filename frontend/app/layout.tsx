import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import "katex/dist/katex.min.css";
import "hcqr.js/style.css";
import { RenderThemeProvider } from "hcqr.js/theme";
import { ThemeProvider } from "@/src/dashboard/layout/navbar/theme-provider"
import { LanguageProvider } from "@/src/i18n/language-provider"
import { Toaster } from "@/components/ui/sonner"

export const metadata: Metadata = {
  title: "有机词典",
  description: "中国药科大学有机化学词典",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head/>
      <body
        className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}
      >
        <LanguageProvider>
          <ThemeProvider
              attribute="class"
              defaultTheme="light"
              forcedTheme="light"
              enableSystem={false}
              disableTransitionOnChange
              storageKey="theme-light"
            >
            <RenderThemeProvider storageKey="hcqr-render-v1">
              {children}
            </RenderThemeProvider>
            <Toaster />
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
