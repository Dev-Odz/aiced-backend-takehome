import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { asUser, asOwner, pool, ALICE, BOB, CAROL, ACME, GLOBEX } from "./helpers";

// Seed committed notes for both groups so SELECT tests have data to read.
// asOwner bypasses RLS, which is what we want for setup/teardown.
beforeAll(async () => {
  await asOwner(
    `insert into notes (id, group_id, author_id, body) values
      ('dddddddd-dddd-dddd-dddd-dddddddddddd', $1, $2, 'Acme note'),
      ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', $3, $4, 'Globex note')`,
    [ACME, ALICE, GLOBEX, BOB]
  );
});

afterAll(async () => {
  await asOwner("delete from notes");
  await pool.end();
});

describe("notes — tenant isolation", () => {
  // ---------------------------------------------------------------------------
  // SELECT
  // ---------------------------------------------------------------------------
  it("alice (Acme only) sees only the Acme note", async () => {
    const rows = await asUser(ALICE, async (q) => {
      const result = await q("select id, group_id from notes");
      return result.rows;
    });

    const ids = rows.map((r) => r.id);
    expect(ids).toContain("dddddddd-dddd-dddd-dddd-dddddddddddd"); // Acme note ✓
    expect(ids).not.toContain("eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"); // Globex note ✗
  });

  it("bob (Globex only) sees only the Globex note", async () => {
    const rows = await asUser(BOB, async (q) => {
      const result = await q("select id, group_id from notes");
      return result.rows;
    });

    const ids = rows.map((r) => r.id);
    expect(ids).toContain("eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"); // Globex note ✓
    expect(ids).not.toContain("dddddddd-dddd-dddd-dddd-dddddddddddd"); // Acme note ✗
  });

  it("carol (both groups) sees notes from both groups", async () => {
    const rows = await asUser(CAROL, async (q) => {
      const result = await q("select id from notes");
      return result.rows;
    });

    const ids = rows.map((r) => r.id);
    expect(ids).toContain("dddddddd-dddd-dddd-dddd-dddddddddddd"); // Acme ✓
    expect(ids).toContain("eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"); // Globex ✓
  });

  // ---------------------------------------------------------------------------
  // INSERT — own group
  // ---------------------------------------------------------------------------
  it("alice can insert a note into Acme (her group)", async () => {
    const result = await asUser(ALICE, async (q) => {
      return q(
        `insert into notes (group_id, author_id, body)
         values ($1, $2, 'Alice test note')
         returning id`,
        [ACME, ALICE]
      );
    });

    // asUser rolls back, so the row won't persist — but the insert must succeed.
    expect(result.rows).toHaveLength(1);
  });

  it("bob can insert a note into Globex (his group)", async () => {
    const result = await asUser(BOB, async (q) => {
      return q(
        `insert into notes (group_id, author_id, body)
         values ($1, $2, 'Bob test note')
         returning id`,
        [GLOBEX, BOB]
      );
    });

    expect(result.rows).toHaveLength(1);
  });

  // ---------------------------------------------------------------------------
  // INSERT — cross-tenant (must be blocked by RLS)
  // ---------------------------------------------------------------------------
  it("alice cannot insert a note into Globex (not her group)", async () => {
    await expect(
      asUser(ALICE, async (q) => {
        return q(
          `insert into notes (group_id, author_id, body)
           values ($1, $2, 'Alice tries Globex')
           returning id`,
          [GLOBEX, ALICE]
        );
      })
    ).rejects.toThrow();
  });

  it("bob cannot insert a note into Acme (not his group)", async () => {
    await expect(
      asUser(BOB, async (q) => {
        return q(
          `insert into notes (group_id, author_id, body)
           values ($1, $2, 'Bob tries Acme')
           returning id`,
          [ACME, BOB]
        );
      })
    ).rejects.toThrow();
  });

  // ---------------------------------------------------------------------------
  // INSERT — author_id forgery (must be blocked by RLS)
  // ---------------------------------------------------------------------------
  it("alice cannot forge bob's author_id in her own group", async () => {
    await expect(
      asUser(ALICE, async (q) => {
        return q(
          `insert into notes (group_id, author_id, body)
           values ($1, $2, 'Alice forging Bob')
           returning id`,
          [ACME, BOB] // author_id is BOB, but caller is ALICE
        );
      })
    ).rejects.toThrow();
  });
});