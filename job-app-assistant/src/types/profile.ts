import type {
  profiles,
  workExperiences,
  education,
  certificationsAwards,
  supplementalQa,
} from "@/db/schema";

// Derived from the Drizzle schema, so a column change flows into every type below.
// Child rows omit server-assigned keys: rows added in the editor don't have them yet.
type ServerKeys = "id" | "profileId";

export type ProfileFields = Pick<
  typeof profiles.$inferSelect,
  "id" | "fullName" | "email" | "phone" | "location" | "summary" | "skills"
>;
export type WorkExperienceInput = Omit<typeof workExperiences.$inferInsert, ServerKeys | "order">;
export type EducationInput = Omit<typeof education.$inferInsert, ServerKeys>;
export type CertificationInput = Omit<typeof certificationsAwards.$inferInsert, ServerKeys>;
export type SupplementalQaInput = Omit<typeof supplementalQa.$inferInsert, ServerKeys>;

// What parse-resume returns and save-profile stores
export type ParsedResume = Omit<ProfileFields, "id"> & {
  workExperiences?: WorkExperienceInput[];
  education?: EducationInput[];
  certificationsAwards?: CertificationInput[];
};

// Body of PUT /api/profile, sent by the profile editor
export type ProfileUpdate = {
  profile: ProfileFields;
  workExperiences: WorkExperienceInput[];
  education: EducationInput[];
  certificationsAwards: CertificationInput[];
  supplementalQa: SupplementalQaInput[];
};
