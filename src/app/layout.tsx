import "./globals.css";
import Shell from "@/components/Shell";

export const metadata = { title: "CampusFest Growth Center", description: "Attendee growth dashboard, campaign manager and AI analyst" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
