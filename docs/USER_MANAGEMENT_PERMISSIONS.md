# User management: who may do what

The Control Room's **Users** section (`/admin/users`) is protected three times: the proxy turns strangers away, every page and
action asks the server who is calling, and every database function checks the caller's role (and, for actions on a person,
their **rank**) again. Hiding a button is tidiness; the database is the lock. A test runs the web app's table below against
the real functions for every role (and every pair of roles for the rank rules).

## What each role may do

| | Super admin | Admin | Moderator | Content manager | Support |
| --- | :-: | :-: | :-: | :-: | :-: |
| Open the member directory, a profile, its history | yes | yes | yes | no | yes |
| See an **e-mail address** (list, profile, search) | yes | yes | no | no | yes |
| Read and add notes (about someone you may act on, see below) | yes | yes | yes | no | yes |
| Change the words of a note | its author only | its author only | its author only | no | its author only |
| Delete a note | any | one written by someone of lower rank, and your own | your own | no | your own |
| Record a warning | yes | yes | yes | no | no |
| Suspend an account / lift a suspension | yes | yes | yes | no | no |
| Deactivate / reactivate an account | yes | yes | no | no | no |
| Change roles | yes (any) | yes (the three lower roles only) | no | no | no |
| Export the list as CSV | yes | yes | no | no | no |
| See the insights (numbers only) | yes | yes | yes | no | yes |

The single source of this table in code is `PERMISSIONS` and `FUNCTION_ROLES` in `src/features/admin/roles.ts`.

## Rank: who may act on whom

Ranks: super admin 5, admin 4, moderator 3, content manager 2, support 1, regular member 0.

1. **Never on yourself**: no suspending, deactivating, warning or changing the role of your own account. You also cannot read or
   write notes or history about yourself.
2. **Only on someone of lower rank.** A moderator can act on members and on content managers and support, never on a
   moderator, admin or super admin. An admin can act on moderators and below. Only a super admin can act on an admin, and a
   super admin may also act on another super admin.
3. **Role changes**: only a super admin gives or takes `admin` and `super_admin`. An admin may only move people among
   `moderator`, `content_manager`, `support` and "regular member".
4. **The last active super admin is protected.** An account that is suspended or deactivated does not count as active, and a
   restricted super admin cannot act at all. Because only a super admin can reach another super admin, the guard
   (`last_super_admin`) also stands behind every suspend, deactivate and demote as a second lock.
5. **Nobody lifts, shortens or replaces what someone of higher rank set.** A moderator cannot restore an account an admin
   suspended, nor suspend it again for one day to shorten the admin's decision; an admin cannot deactivate and then reactivate
   an account a super admin suspended to get around it. Bringing back a *deactivated* account is for admins and super admins.
   (A restriction put on by hand in the database, with no history row, counts as rank 0: anyone allowed to restore may lift it.)
6. **A restricted account is not an administrator.** While an administrator is suspended or deactivated, the database treats
   them as having no role (`admin_my_role`, `admin_require`, the live channel rule), so they lose the Control Room at once.
   A restricted account also cannot be given a role.

7. **Notes and history are private records.** They can be read, or added to, only for someone you may act on (rules 1 and 2):
   never your own, never someone of your rank or above. The profile itself still opens, and says "not shown to you".
8. **Only the author changes a note's words**, so a note always says what its named author wrote. It may be removed by its author,
   by a super admin, or by an admin over someone of lower rank.

## What is recorded

Every action writes, in the same database transaction as the change, a row in the account's **history** (`user_account_actions`:
who, their role, what, why, when) and an entry in the **audit log** (`admin_audit_log`, readable by super admins and admins).
The reason is required (5 to 500 characters, no control characters and no invisible direction-changing characters).
The audit names `account.*` and `admin.role_changed` can be written only by these functions: Stage 01's hand-written entry
function refuses them, so nobody can add a look-alike. An export writes an audit entry too (how many rows, which
filters; never the search words or any address).

## What is never shown

- A **private room** or **private playlist**: neither its name nor the fact that this person made or joined one (the recent-activity
  list shows public ones only; the totals on the profile count everything without saying which).
- **Message content** (only a count).
- **Passwords, tokens, sessions, IP addresses, or anything from signing in** beyond the time of the last password sign-in.
- Notes and history are never visible to the person they are about: there is no browser access to the tables at all, and the
  member's own "Download my data" does not read them.
