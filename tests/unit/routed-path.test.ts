import { describe, expect, it } from "vitest";

import { adminLoginUrl, isAdminPath, safeAdminNext } from "@/features/admin/access";
import { isGuestOnlyPath, isProtectedPath, routedPath } from "@/lib/auth/routes";

/**
 * One page can be asked for in many spellings, and the proxy is handed the spelling that was SENT. These are the ways the
 * router reads an address, so every check on it asks about the same thing. (Found by probing the live site: a percent-encoded
 * spelling of an admin address walked past the proxy, and only the page's own check turned the visitor away.)
 */
describe("routedPath: the page the router will open", () => {
  it.each([
    ["/admin/dashboard", "/admin/dashboard"],
    ["/%61dmin/dashboard", "/admin/dashboard"],
    ["/%61%64%6d%69%6e/dashboard", "/admin/dashboard"],
    ["/admin%2Fusers", "/admin/users"],
    ["/admin%2fusers", "/admin/users"],
    ["/%2561dmin/dashboard", "/admin/dashboard"],
    ["/%252561dmin/dashboard", "/admin/dashboard"],
    ["//admin//users", "/admin/users"],
    ["/admin/./users/", "/admin/users"],
    ["/x/../admin/users", "/admin/users"],
    ["/admin/users/../system", "/admin/system"],
    ["/admin%2F..%2Fadmin%2Fusers", "/admin/users"],
    ["/admin\\users", "/admin/users"],
    ["/", "/"],
    ["", "/"],
    ["/..", "/"],
    ["/../../admin", "/admin"],
    ["/u/some%20name", "/u/some name"],
  ])("%s → %s", (input, expected) => {
    expect(routedPath(input)).toBe(expected);
  });

  it("never throws, whatever it is given (a broken %-sequence is left alone)", () => {
    for (const input of ["%", "%z", "%zz/admin", "/admin%", "/%E0%A4%A", "/%00", "%".repeat(5000), "/a".repeat(5000)]) {
      expect(() => routedPath(input), input.slice(0, 20)).not.toThrow();
    }
    expect(routedPath("/admin%zz")).toBe("/admin%zz");
  });
});

describe("every spelling of a protected address is that address", () => {
  it("the Control Room", () => {
    for (const path of ["/%61dmin", "/%61dmin/users", "/admin%2Fusers", "/%2561dmin/users", "//admin//users", "/a/../admin/users"]) expect(isAdminPath(path), path).toBe(true);
    for (const path of ["/administrator", "/%61dministrator", "/admins", "/ADMIN/users", "/", "/api/v1/admin"]) expect(isAdminPath(path), path).toBe(false);
  });
  it("the member area and the guest pages", () => {
    for (const path of ["/%64ashboard", "/%6cibrary/x", "/%73ettings", "/rooms%2Fabc", "/u/%2e%2e/dashboard"]) expect(isProtectedPath(path), path).toBe(true);
    for (const path of ["/%6cogin", "/sign%75p", "/forgot%2Dpassword"]) expect(isGuestOnlyPath(path), path).toBe(true);
    for (const path of ["/roomsfoo", "/%72oomsfoo", "/profiles", "/reset-password"]) expect(isProtectedPath(path) || isGuestOnlyPath(path), path).toBe(false);
  });
  it("a 'go back to' address is returned in its plain spelling, and never leaves the Control Room or lands on its sign-in page", () => {
    expect(safeAdminNext("/%61dmin/users?page=2")).toBe("/admin/users?page=2");
    expect(safeAdminNext("/admin%2Fusers#top")).toBe("/admin/users#top");
    expect(adminLoginUrl("/%61dmin/system")).toBe("/admin/login?next=%2Fadmin%2Fsystem");
    for (const bad of ["/%61dmin/login", "/%61dmin", "/admin%2Flogin", "/%64ashboard", "/x/..%2F..%2Fdashboard"]) expect(safeAdminNext(bad), bad).toBe("/admin/dashboard");
  });
});
