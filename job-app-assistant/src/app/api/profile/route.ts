import { NextResponse } from "next/server";
import { db, TEST_USER_ID } from "@/db";
import {
  profiles,
  workExperiences,
  education,
  certificationsAwards,
  supplementalQa,
} from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import type { ProfileUpdate } from "@/types/profile";

export async function GET() {
  try {
    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, TEST_USER_ID))
      .orderBy(desc(profiles.createdAt))
      .limit(1);

    if (!profile) {
      return NextResponse.json({ error: "No profile found" }, { status: 404 });
    }

    const workExp = await db
      .select()
      .from(workExperiences)
      .where(eq(workExperiences.profileId, profile.id));

    const edu = await db
      .select()
      .from(education)
      .where(eq(education.profileId, profile.id));

    const certs = await db
      .select()
      .from(certificationsAwards)
      .where(eq(certificationsAwards.profileId, profile.id));

    const supplementalQaRows = await db
      .select()
      .from(supplementalQa)
      .where(eq(supplementalQa.profileId, profile.id));

    return NextResponse.json({
      profile,
      workExperiences: workExp,
      education: edu,
      certificationsAwards: certs,
      supplementalQa: supplementalQaRows,
    });
  } catch (error) {
    console.error("Fetch profile error:", error);
    return NextResponse.json(
      { error: "Failed to fetch profile" },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request) {
  try {
    // A type assertion, not validation: it documents the expected shape but doesn't check it at runtime
    const body = (await req.json()) as ProfileUpdate;
    const {
      profile,
      workExperiences: workExp,
      education: edu,
      certificationsAwards: certs,
      supplementalQa: supplementalQaRows,
    } = body;

    // Update the main profile fields
    await db
      .update(profiles)
      .set({
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        summary: profile.summary,
        skills: profile.skills,
        addressLine1: profile.addressLine1,
        addressLine2: profile.addressLine2,
        city: profile.city,
        state: profile.state,
        postalCode: profile.postalCode,
        country: profile.country,
        linkedinUrl: profile.linkedinUrl,
        githubUrl: profile.githubUrl,
        portfolioUrl: profile.portfolioUrl,
        standardAnswers: profile.standardAnswers,
      })
      .where(eq(profiles.id, profile.id));

    // For related tables, simplest approach for now: delete all existing rows, re-insert current state.
    // This correctly handles adds/removes/edits without needing to track individual row changes.
    await db
      .delete(workExperiences)
      .where(eq(workExperiences.profileId, profile.id));
    await db.delete(education).where(eq(education.profileId, profile.id));
    await db
      .delete(certificationsAwards)
      .where(eq(certificationsAwards.profileId, profile.id));
    await db
      .delete(supplementalQa)
      .where(eq(supplementalQa.profileId, profile.id));

    if (workExp.length > 0) {
      await db.insert(workExperiences).values(
        workExp.map((exp, index) => ({
          profileId: profile.id,
          company: exp.company,
          title: exp.title,
          startDate: exp.startDate,
          endDate: exp.endDate,
          bulletPoints: exp.bulletPoints,
          order: index,
        })),
      );
    }

    if (edu.length > 0) {
      await db.insert(education).values(
        edu.map((e) => ({
          profileId: profile.id,
          school: e.school,
          degreeLevel: e.degreeLevel,
          majors: e.majors,
          minor: e.minor,
          startDate: e.startDate,
          endDate: e.endDate,
        })),
      );
    }

    if (certs.length > 0) {
      await db.insert(certificationsAwards).values(
        certs.map((c) => ({
          profileId: profile.id,
          title: c.title,
          issuer: c.issuer,
          date: c.date,
          type: c.type,
        })),
      );
    }

    if (supplementalQaRows.length > 0) {
      await db.insert(supplementalQa).values(
        supplementalQaRows.map((qa) => ({
          profileId: profile.id,
          question: qa.question,
          answer: qa.answer,
        })),
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update profile error:", error);
    return NextResponse.json(
      { error: "Failed to update profile" },
      { status: 500 },
    );
  }
}
