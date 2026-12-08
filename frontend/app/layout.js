import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import {
  TenantProvider,
  themeName,
} from "@saraswati/tenant-kit";
import "@saraswati/tenant-kit/themes.css";
import "./globals.css";
import http from "node:http";

export const metadata = {
  title: "Headmaster Dashboard",
};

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
  const host =
    process.env.HEADMASTER_TENANT_HOST ||
    requestHeaders.get("host")?.split(":")[0];

  const apiUrl = new URL(
    `${process.env.HEADMASTER_API_INTERNAL_URL}/school`
  );

  const school = await new Promise((resolve, reject) => {
    const req = http.request(
      apiUrl,
      {
        method: "GET",
        headers: {
          Host: host,
        },
      },
      (response) => {
        let data = "";

        response.on("data", (chunk) => {
          data += chunk;
        });

        response.on("end", () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(
              new Error(`School API failed: ${response.statusCode} - ${data}`)
            );
            return;
          }

          try {
            resolve(JSON.parse(data));
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    req.on("error", reject);
    req.end();
  });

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