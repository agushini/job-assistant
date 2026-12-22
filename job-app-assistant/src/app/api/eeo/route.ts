import { NextResponse } from "next/server";
import { db, TEST_USER_ID } from "@/db";
import { profiles, eeoResponses } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { EMPTY_EEO_ANSWERS, isValidEeoAnswers } from "@/lib/eeo";

// Separate from /api/profile so EEO data is only loaded by code that asks for it by name
async function getProfileId() {
  const [profile] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.userId, TEST_USER_ID))
    .orderBy(desc(profiles.createdAt))
    .limit(1);
  return profile?.id ?? null;
}

export async function GET() {
  try {
    const profileId = await getProfileId();
    if (!profileId) {
      return NextResponse.json({ error: "No profile found" }, { status: 404 });
    }

    const [row] = await db
      .select({
        gender: eeoResponses.gender,
        raceEthnicity: eeoResponses.raceEthnicity,
        hispanicLatino: eeoResponses.hispanicLatino,
        veteranStatus: eeoResponses.veteranStatus,
        disabilityStatus: eeoResponses.disabilityStatus,
      })
      .from(eeoResponses)
      .where(eq(eeoResponses.profileId, profileId));

    // No row yet just means nothing answered, not an error
    return NextResponse.json({ eeo: row ?? EMPTY_EEO_ANSWERS });
  } catch (error) {
    console.error("Fetch EEO error:", error);
    return NextResponse.json({ error: "Failed to fetch EEO answers" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body: unknown = await req.json();
    // Real validation, unlike /api/profile's type assertion: only canonical values reach the table
    if (!isValidEeoAnswers(body)) {
      return NextResponse.json({ error: "Invalid EEO answers" }, { status: 400 });
    }

    const profileId = await getProfileId();
    if (!profileId) {
      return NextResponse.json({ error: "No profile found" }, { status: 404 });
    }

    // Pick the five fields explicitly so extra keys in the body can't be written
    const answers = {
      gender: body.gender,
      raceEthnicity: body.raceEthnicity,
      hispanicLatino: body.hispanicLatino,
      veteranStatus: body.veteranStatus,
      disabilityStatus: body.disabilityStatus,
    };

    // Upsert: one statement creates the row on first save and updates it after, keeping 1:1
    await db
      .insert(eeoResponses)
      .values({ profileId, ...answers })
      .onConflictDoUpdate({
        target: eeoResponses.profileId,
        set: { ...answers, updatedAt: new Date() },
      });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update EEO error:", error);
    return NextResponse.json({ error: "Failed to save EEO answers" }, { status: 500 });
  }
}
