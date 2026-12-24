import { proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export {
  proxyToApi as DELETE,
  proxyToApi as GET,
  proxyToApi as PATCH,
  proxyToApi as POST,
  proxyToApi as PUT
};
