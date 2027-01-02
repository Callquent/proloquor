import type { ReactNode } from "react";
import "@/styles/globals.css";

export const viewport = { width: "device-width", initialScale: 1 };

export const metadata = {
  title: "Diaporama photos",
  description: "Albums photo et diaporamas",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
