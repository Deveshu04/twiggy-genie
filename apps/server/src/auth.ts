import { jwtVerify, SignJWT } from "jose";

const DEV_SECRET = "twiggy-genie-dev-secret-not-for-production";
const MIN_SECRET_LENGTH = 32;
const PUBLIC_SECRETS = [DEV_SECRET, "change-me-to-a-long-random-secret-at-least-32-chars"];

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(process.env.AUTH_SECRET?.trim() || DEV_SECRET);
}

export function assertAuthConfigured(): void {
  const secret = process.env.AUTH_SECRET?.trim() ?? "";
  const isWeak = secret.length < MIN_SECRET_LENGTH || PUBLIC_SECRETS.includes(secret);
  if (process.env.NODE_ENV === "production" && isWeak) {
    throw new Error(
      `AUTH_SECRET must be a private random value of at least ${MIN_SECRET_LENGTH} characters in production.`
    );
  }
}

export async function signUserToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecretKey());
}

export async function verifyUserToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"] });
    return payload.sub || null;
  } catch {
    return null;
  }
}
