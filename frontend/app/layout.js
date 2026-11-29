import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import {
  TenantProvider,
  themeName,
} from "@saraswati/tenant-kit";
import "@saraswati/tenant-kit/themes.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});


async function getSchoolConfig() {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host")?.split(":")[0];

  const response = await fetch(
    `${process.env.HEADMASTER_API_INTERNAL_URL}/school`,
    {
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`School API failed: ${response.status}`);
  }

  const school = await response.json();

  return {
    ...school,
    slug: "",
    place: "",
    logoUrl: school.logoUrl || "",
    faviconUrl: "",
    layout: "default",
    smsSenderName: "",
    supportEmail: "",
    features: {},
    languages: {
      default: "en",
      enabled: ["en"],
      names: { en: "English" },
    },
    labels: {},
    theme: themeName(school.theme),
  };
}


export default async function RootLayout({ children }) {
  const config = await getSchoolConfig();

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      data-theme={config.theme}
    >
      <body>
        <TenantProvider config={config}>
          {children}
        </TenantProvider>
      </body>
    </html>
  );
}