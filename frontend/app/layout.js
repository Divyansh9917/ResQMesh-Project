import "./globals.css";

export const metadata = {
  title: "ResQMesh — Infrastructure Status",
  description: "Distributed Job Scheduling and Self-Healing Platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
