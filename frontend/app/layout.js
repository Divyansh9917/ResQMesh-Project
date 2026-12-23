import "./globals.css";

export const metadata = {
  title: "ResQMesh Dashboard",
  description: "Distributed Job Scheduling and Self-Healing Platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
