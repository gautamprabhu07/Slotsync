import "./globals.css";

export const metadata = { title: "SlotSync", description: "Vehicle service scheduling" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
