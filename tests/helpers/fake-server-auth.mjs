// serverAuth with the signed-in user taken from globalThis.__fake.user
// (null = signed out). Everything else is the real module.
export * from "@/lib/serverAuth?real";
import { ForbiddenRoleError } from "@/lib/serverAuth?real";

export async function requireServerUser() {
  const user = globalThis.__fake?.user;
  if (!user) throw new Error("Missing bearer token.");
  return { email_confirmed_at: new Date(0).toISOString(), profile: {}, verifyLater: { unverified: false, hasRow: true, finished: null, registeredEmail: null, emailChanges: 0, authUpdatedAtMs: null }, ...user };
}

export async function requireServerRole(request, roles) {
  const user = await requireServerUser(request);
  if (!user.role || !roles.includes(user.role)) throw new ForbiddenRoleError("You are not authorized to perform this action.");
  return user;
}
