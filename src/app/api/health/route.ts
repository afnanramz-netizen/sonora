import { siteConfig } from "@/config/site";

/**
 * Tells uptime checks and deployments that the app is serving requests.
 * It deliberately reveals nothing about configuration or integrations.
 */
export function GET() {
  return Response.json({ status: "ok", app: siteConfig.name });
}
