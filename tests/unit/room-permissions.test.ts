import { describe, expect, it } from "vitest";

import { canDo, type RoomAction, type RoomRules } from "@/lib/rooms/permissions";
import { INVITE_POLICIES } from "@/lib/rooms/settings";
import { ROOM_ROLES, roleLabel, type RoomRole } from "@/types/rooms";

const OPEN: RoomRules = { status: "open", invitePolicy: "managers", linksEnabled: true, modsCanRemove: true };
const CLOSED: RoomRules = { ...OPEN, status: "closed" };

describe("room permission matrix (what the screens show; the database decides for real)", () => {
  it("calls the database role co_host a Moderator", () => {
    expect(ROOM_ROLES.map(roleLabel)).toEqual(["Host", "Moderator", "Member"]);
  });

  it("gives nothing to someone who is not in the room", () => {
    const actions: RoomAction[] = ["edit_settings", "invite_friend", "create_link", "see_invitations", "change_role", "remove_member", "transfer_ownership", "close_room", "delete_room", "leave_room", "add_songs", "control_playback"];
    for (const action of actions) expect(canDo(action, null, OPEN, "member"), action).toBe(false);
  });

  it("lets only the host change settings, hand the room on, or close it", () => {
    for (const action of ["edit_settings", "transfer_ownership", "close_room"] as const) {
      expect(canDo(action, "host", OPEN)).toBe(true);
      expect(canDo(action, "co_host", OPEN)).toBe(false);
      expect(canDo(action, "member", OPEN)).toBe(false);
    }
  });

  it("lets only the host delete a room, even a closed one", () => {
    expect(canDo("delete_room", "host", CLOSED)).toBe(true);
    expect(canDo("delete_room", "co_host", OPEN)).toBe(false);
    expect(canDo("delete_room", "member", OPEN)).toBe(false);
  });

  it("lets everyone but the host leave", () => {
    expect(canDo("leave_room", "host", OPEN)).toBe(false);
    expect(canDo("leave_room", "co_host", OPEN)).toBe(true);
    expect(canDo("leave_room", "member", CLOSED)).toBe(true);
  });

  it("lets only the host change a role, and never the host's own", () => {
    expect(canDo("change_role", "host", OPEN, "member")).toBe(true);
    expect(canDo("change_role", "host", OPEN, "co_host")).toBe(true);
    expect(canDo("change_role", "host", OPEN, "host")).toBe(false);
    expect(canDo("change_role", "host", OPEN, null)).toBe(false);
    expect(canDo("change_role", "co_host", OPEN, "member")).toBe(false);
    expect(canDo("change_role", "member", OPEN, "member")).toBe(false);
  });

  it("follows the room's setting for who may invite, for both ways of inviting", () => {
    const expected: Record<(typeof INVITE_POLICIES)[number], Record<RoomRole, boolean>> = {
      host_only: { host: true, co_host: false, member: false },
      managers: { host: true, co_host: true, member: false },
      members: { host: true, co_host: true, member: true },
    };
    for (const policy of INVITE_POLICIES) {
      for (const role of ROOM_ROLES) {
        const rules = { ...OPEN, invitePolicy: policy };
        expect(canDo("invite_friend", role, rules), `${policy}/${role}`).toBe(expected[policy][role]);
        expect(canDo("create_link", role, rules), `${policy}/${role}`).toBe(expected[policy][role]);
      }
    }
  });

  it("turns off links, but not invitations to friends, when links are switched off", () => {
    const rules = { ...OPEN, linksEnabled: false };
    expect(canDo("create_link", "host", rules)).toBe(false);
    expect(canDo("invite_friend", "host", rules)).toBe(true);
  });

  it("lets the host remove anyone else, and a moderator only ordinary members, only if allowed", () => {
    expect(canDo("remove_member", "host", OPEN, "member")).toBe(true);
    expect(canDo("remove_member", "host", OPEN, "co_host")).toBe(true);
    expect(canDo("remove_member", "host", OPEN, "host")).toBe(false);
    expect(canDo("remove_member", "co_host", OPEN, "member")).toBe(true);
    expect(canDo("remove_member", "co_host", OPEN, "co_host")).toBe(false);
    expect(canDo("remove_member", "co_host", OPEN, "host")).toBe(false);
    expect(canDo("remove_member", "co_host", { ...OPEN, modsCanRemove: false }, "member")).toBe(false);
    expect(canDo("remove_member", "member", OPEN, "member")).toBe(false);
  });

  it("shows invitations to hosts and moderators only", () => {
    expect(canDo("see_invitations", "host", OPEN)).toBe(true);
    expect(canDo("see_invitations", "co_host", OPEN)).toBe(true);
    expect(canDo("see_invitations", "member", OPEN)).toBe(false);
  });

  it("closes the door on everything that adds or changes, once a room is closed", () => {
    for (const action of ["edit_settings", "invite_friend", "create_link", "change_role", "transfer_ownership", "close_room", "add_songs", "control_playback"] as const) {
      expect(canDo(action, "host", CLOSED, "member"), action).toBe(false);
    }
  });

  it("lets only the host and moderators control playback", () => {
    expect(canDo("control_playback", "host", OPEN)).toBe(true);
    expect(canDo("control_playback", "co_host", OPEN)).toBe(true);
    expect(canDo("control_playback", "member", OPEN)).toBe(false);
    expect(canDo("add_songs", "member", OPEN)).toBe(true);
  });
});
