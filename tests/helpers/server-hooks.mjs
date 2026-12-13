// Test-only module hooks: lets node --test import server modules (src/lib/*Server.ts)
// with "@/..." paths, "server-only" stubbed, and the database / platform
// Stripe client replaced by in-memory fakes (fake-server-deps.mjs).
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKES = new URL("./fake-server-deps.mjs", import.meta.url).href;
const FAKE_AUTH = new URL("./fake-server-auth.mjs", import.meta.url).href;
const STUBBED = new Set(["@/lib/supabaseAdmin", "@/lib/stripeClient", "@/lib/resendServer"]);

function withExtension(path) {
  for (const candidate of [`${path}.ts`, `${path}.tsx`, `${path}.mjs`, `${path}/index.ts`, path]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

let fakeStripeSdk = false;
export async function initialize(data) {
  fakeStripeSdk = Boolean(data?.fakeStripeSdk);
}

export async function resolve(specifier, context, next) {
  if (fakeStripeSdk && specifier === "stripe") return { url: new URL("./fake-stripe-sdk.mjs", import.meta.url).href, shortCircuit: true };
  if (specifier === "server-only") return { url: "data:text/javascript,export {};", shortCircuit: true };
  if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, context);
  if (STUBBED.has(specifier)) return { url: FAKES, shortCircuit: true };
  if (specifier === "@/lib/serverAuth") return { url: FAKE_AUTH, shortCircuit: true };
  if (specifier === "@/lib/serverAuth?real") return { url: `${pathToFileURL(`${ROOT}src/lib/serverAuth.ts`).href}?real`, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const file = withExtension(`${ROOT}src/${specifier.slice(2)}`);
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    const file = withExtension(fileURLToPath(new URL(specifier, context.parentURL)));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return next(specifier, context);
}

/** .tsx (email templates, components): replaced by inert stubs with the same export names. */
export async function load(url, context, next) {
  if (url.startsWith("file:") && url.endsWith(".tsx")) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    const names = new Set();
    for (const match of source.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/g)) names.add(match[1]);
    const lines = [...names].map((name) => `export function ${name}() { return null; }`);
    if (/export\s+default/.test(source)) lines.push("export default function Stub() { return null; }");
    return { format: "module", source: lines.join("\n"), shortCircuit: true };
  }
  return next(url, context);
}
