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

// Fields a resume can supply
type ResumeFields = Pick<
  typeof profiles.$inferSelect,
  "id" | "fullName" | "email" | "phone" | "location" | "summary" | "skills"
>;

// Entered by the user in the profile editor, not parsed from a resume
export type ContactFields = Pick<
  typeof profiles.$inferSelect,
  | "addressLine1"
  | "addressLine2"
  | "city"
  | "state"
  | "postalCode"
  | "country"
  | "linkedinUrl"
  | "githubUrl"
  | "portfolioUrl"
>;

// The candidate's own answers to screening questions that are the same for every job.
// Plain text ("Yes", "2 weeks"); the extension maps it onto each form's options.
export type StandardAnswers = {
  workAuthorized?: string;
  requiresSponsorship?: string;
  over18?: string;
  willingToRelocate?: string;
  workArrangement?: string;
  startDate?: string;
  salaryExpectation?: string;
  securityClearance?: string;
  nonCompete?: string;
};

export type ProfileFields = ResumeFields &
  ContactFields &
  Pick<typeof profiles.$inferSelect, "standardAnswers">;
export type WorkExperienceInput = Omit<typeof workExperiences.$inferInsert, ServerKeys | "order">;
export type EducationInput = Omit<typeof education.$inferInsert, ServerKeys>;
export type CertificationInput = Omit<typeof certificationsAwards.$inferInsert, ServerKeys>;
export type SupplementalQaInput = Omit<typeof supplementalQa.$inferInsert, ServerKeys>;

// What parse-resume returns and save-profile stores
export type ParsedResume = Omit<ResumeFields, "id"> & {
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
