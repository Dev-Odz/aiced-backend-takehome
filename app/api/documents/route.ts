import { NextRequest, NextResponse } from "next/server";
import { createUserClient } from "@/lib/supabase";
import { z } from "zod";

const CreateNoteSchema = z.object({
  group_id: z.string().uuid({ message: "group_id must be a valid UUID" }),
  body: z.string().min(1, { message: "body must not be empty" }).max(10_000, {
    message: "body must be 10 000 characters or fewer",
  }),
});

/**
 * GET /api/notes
 * Returns the notes the caller is allowed to see.
 *
 * Uses the caller's session so RLS applies — the database enforces tenant
 * isolation, this route does no additional filtering.
 */
export async function GET(req: NextRequest) {
  const supabase = createUserClient(req);

  const { data, error } = await supabase
    .from("notes")
    .select("id, group_id, author_id, body, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ notes: data });
}

/**
 * POST /api/notes
 * Create a note. Validates input with zod, then lets RLS enforce that the
 * caller actually belongs to the target group. The author_id is set from the
 * session — callers cannot forge it.
 */
export async function POST(req: NextRequest) {
  // Parse body safely — malformed JSON should be a 400, not a 500.
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = CreateNoteSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  const supabase = createUserClient(req);
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { group_id, body } = parsed.data;

  const { data, error } = await supabase
    .from("notes")
    .insert({ group_id, body, author_id: user.id })
    .select("id, group_id, author_id, body, created_at, updated_at")
    .single();

  if (error) {
    // RLS blocks inserts into groups the caller doesn't belong to.
    // Supabase surfaces this as a row-not-found after the insert is rejected.
    if (
      error.code === "42501" ||
      error.message.toLowerCase().includes("row-level security") ||
      error.code === "PGRST116" // PostgREST "no rows returned" — RLS filtered the insert
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ note: data }, { status: 201 });
}