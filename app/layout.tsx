import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./nexus-spacing.css";
import "./nexus-theme.css";
import "./neural-agent-network.css";
import { WorkspaceProvider } from "@/components/workspace-provider";
import NexusAssistant from "@/components/nexus-assistant";
export const viewport: Viewport = { themeColor: "#050a1d" };
export const metadata: Metadata = {
  icons: { icon: "/icons/nexus-48.png", apple: "/icons/nexus-192.png?v=orbit" },
  title: "Gulf Wing | Mission Control",
  description:
    "Personal assistant workspace with local voice, private knowledge, business operations and optional connected services.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <WorkspaceProvider>
          <NexusAssistant>{children}</NexusAssistant>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
