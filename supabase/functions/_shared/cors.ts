const DEFAULT_PUBLIC_APP_URL = "https://flux-sport.com";

const BASE_ALLOWED_HEADERS =
  "authorization, x-client-info, apikey, content-type";

const isNativeOrLocalOrigin = (origin: string): boolean => {
  if (!origin) return false;
  return (
    origin === "https://localhost" ||
    origin === "http://localhost" ||
    origin === "capacitor://localhost" ||
    origin === "ionic://localhost" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  );
};

export const getPublicAppUrl = (): string => {
  const raw = (Deno.env.get("PUBLIC_APP_URL") || DEFAULT_PUBLIC_APP_URL).trim();
  return raw.replace(/\/+$/, "") || DEFAULT_PUBLIC_APP_URL;
};

export const getCorsHeaders = (
  req: Request,
  extraHeaders: string[] = [],
): Record<string, string> => {
  const origin = (req.headers.get("origin") || "").trim();
  const envOriginsRaw = (Deno.env.get("ALLOWED_ORIGINS") || "").trim();

  let allowOrigin = "*";
  const headers: Record<string, string> = {};

  if (envOriginsRaw) {
    const configured = envOriginsRaw
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    const publicUrl = getPublicAppUrl();
    if (!configured.includes(publicUrl)) configured.push(publicUrl);

    if (origin && (configured.includes(origin) || isNativeOrLocalOrigin(origin))) {
      allowOrigin = origin;
      headers["Vary"] = "Origin";
    } else if (!origin) {
      allowOrigin = publicUrl;
    } else {
      allowOrigin = publicUrl;
      headers["Vary"] = "Origin";
    }
  }

  const allowHeaders = extraHeaders.length > 0
    ? `${BASE_ALLOWED_HEADERS}, ${extraHeaders.join(", ")}`
    : BASE_ALLOWED_HEADERS;

  return {
    ...headers,
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": allowHeaders,
  };
};
