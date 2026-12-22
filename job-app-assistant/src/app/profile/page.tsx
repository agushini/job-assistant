"use client";

import { useState, useEffect } from "react";
import styles from "./profile.module.css";
import type {
  ContactFields,
  ProfileFields,
  WorkExperienceInput,
  EducationInput,
  CertificationInput,
  SupplementalQaInput,
  StandardAnswers,
} from "@/types/profile";
import { EEO_QUESTIONS, EEO_QUESTION_KEYS, type EeoAnswers, type EeoQuestion } from "@/lib/eeo";

const YES_NO = ["Yes", "No"];

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileFields | null>(null);
  const [skillsText, setSkillsText] = useState("");
  const [workExperiences, setWorkExperiences] = useState<WorkExperienceInput[]>([]);
  const [educationList, setEducationList] = useState<EducationInput[]>([]);
  const [certs, setCerts] = useState<CertificationInput[]>([]);
  const [status, setStatus] = useState("");
  const [supplementalQa, setSupplementalQA] = useState<SupplementalQaInput[]>([]);
  const [eeo, setEeo] = useState<EeoAnswers | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then((res) => res.json())
      .then((data) => {
        if (data.error) {
          setStatus(data.error);
          return;
        }
        setProfile(data.profile);
        setSkillsText((data.profile.skills ?? []).join(", "));
        setWorkExperiences(data.workExperiences);
        setEducationList(data.education);
        setCerts(data.certificationsAwards);
        setSupplementalQA(data.supplementalQa);
      });
    // Separate request: EEO answers live in their own table behind their own route
    fetch("/api/eeo")
      .then((res) => res.json())
      .then((data) => {
        if (!data.error) setEeo(data.eeo);
      });
  }, []);

  const handleSave = async () => {
    setStatus("Saving...");
    const skillsArray = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // Both saves run in parallel; they touch different tables, so neither waits on the other
    const [profileData, eeoData] = await Promise.all([
      fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: { ...profile, skills: skillsArray },
          workExperiences,
          education: educationList,
          certificationsAwards: certs,
          supplementalQa: supplementalQa,
        }),
      }).then((res) => res.json()),
      eeo
        ? fetch("/api/eeo", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(eeo),
          }).then((res) => res.json())
        : { success: true },
    ]);
    // Not atomic: one save can succeed while the other fails, so name the one that failed
    const errors = [
      profileData.success ? null : `profile: ${profileData.error}`,
      eeoData.success ? null : `EEO: ${eeoData.error}`,
    ].filter(Boolean);
    setStatus(errors.length === 0 ? "Saved!" : `Error saving ${errors.join("; ")}`);
  };

  if (!profile)
    return <div className={styles.page}>{status || "Loading..."}</div>;

  // A blank choice deletes the key, so "not answered" means the field is left for a human, never guessed
  const setStandardAnswer = (key: keyof StandardAnswers, value: string) => {
    const next: StandardAnswers = { ...profile.standardAnswers };
    if (value.trim()) next[key] = value;
    else delete next[key];
    setProfile({ ...profile, standardAnswers: next });
  };

  const standardAnswerInput = (key: keyof StandardAnswers, label: string, choices?: string[]) => (
    <div className={styles.formGroup}>
      <label className={styles.label} htmlFor={choices ? undefined : key} id={`${key}-label`}>
        {label}
      </label>
      {choices ? (
        // Toggle buttons, not a <select>: clicking the active choice again clears it back to "not answered"
        <div className={styles.toggleGroup} role="group" aria-labelledby={`${key}-label`}>
          {choices.map((c) => {
            const isSelected = profile.standardAnswers?.[key] === c;
            return (
              <button
                key={c}
                type="button" // never a submit button
                aria-pressed={isSelected}
                className={`${styles.toggleButton} ${isSelected ? styles.toggleButtonSelected : ""}`}
                onClick={() => setStandardAnswer(key, isSelected ? "" : c)}
              >
                {c}
              </button>
            );
          })}
        </div>
      ) : (
        <input
          id={key}
          className={styles.input}
          value={profile.standardAnswers?.[key] ?? ""}
          onChange={(e) => setStandardAnswer(key, e.target.value)}
        />
      )}
    </div>
  );

  // A <select>, unlike the toggle buttons above: race and veteran status have long option lists
  const eeoSelect = (answers: EeoAnswers, key: EeoQuestion) => (
    <div className={styles.formGroup} key={key}>
      <label className={styles.label} htmlFor={`eeo-${key}`}>
        {EEO_QUESTIONS[key].label}
      </label>
      <select
        id={`eeo-${key}`}
        className={styles.input}
        value={answers[key] ?? ""}
        // "" (Not answered) is stored as null, which leaves the form field blank for a human
        onChange={(e) => setEeo({ ...answers, [key]: e.target.value || null })}
      >
        <option value="">Not answered</option>
        {EEO_QUESTIONS[key].options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  // One renderer for the nine contact fields instead of nine copies of the same JSX
  const contactInput = (
    key: keyof ContactFields,
    label: string,
    type: "text" | "url" = "text",
  ) => (
    <div className={styles.formGroup}>
      <label className={styles.label} htmlFor={key}>
        {label}
      </label>
      <input
        id={key}
        type={type}
        className={styles.input}
        value={profile[key] ?? ""}
        // Store a cleared field as null, so "missing" has one meaning when forms are filled
        onChange={(e) => setProfile({ ...profile, [key]: e.target.value || null })}
      />
    </div>
  );

  return (
    <div className={styles.page}>
      <h1>Edit Profile</h1>

      {/* Basic Info */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Basic Info</h2>

        <div className={styles.formGroup}>
          <label className={styles.label}>Full Name</label>
          <input
            className={styles.input}
            value={profile.fullName ?? ""}
            onChange={(e) =>
              setProfile({ ...profile, fullName: e.target.value })
            }
          />
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Email</label>
          <input
            className={styles.input}
            value={profile.email ?? ""}
            onChange={(e) => setProfile({ ...profile, email: e.target.value })}
          />
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Phone</label>
          <input
            className={styles.input}
            value={profile.phone ?? ""}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
          />
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Location</label>
          <input
            className={styles.input}
            value={profile.location ?? ""}
            onChange={(e) =>
              setProfile({ ...profile, location: e.target.value })
            }
          />
        </div>

        <div className={styles.formGroup}>
          <label className={styles.label}>Skills (comma-separated)</label>
          <textarea
            className={styles.textarea}
            value={skillsText}
            onChange={(e) => setSkillsText(e.target.value)}
          />
        </div>
      </div>

      {/* Address */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Address</h2>
        {contactInput("addressLine1", "Address Line 1")}
        {contactInput("addressLine2", "Address Line 2")}
        <div className={styles.cardRow}>
          {contactInput("city", "City")}
          {contactInput("state", "State / Province")}
        </div>
        <div className={styles.cardRow}>
          {contactInput("postalCode", "ZIP / Postal Code")}
          {contactInput("country", "Country")}
        </div>
      </div>

      {/* Links */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Links</h2>
        {contactInput("linkedinUrl", "LinkedIn URL", "url")}
        {contactInput("githubUrl", "GitHub URL", "url")}
        {contactInput("portfolioUrl", "Portfolio URL", "url")}
      </div>

      {/* Standard screening answers: filled straight into forms, never guessed by a model */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Screening Answers</h2>
        <p className={styles.hint}>
          Your answers to questions that are the same on every application. Forms are filled from these exactly;
          anything left unanswered is left blank for you to review. Click a selected answer again to clear it.
          Work authorization and sponsorship refer to the Country above.
        </p>
        {standardAnswerInput("workAuthorized", "Legally authorized to work in your country?", YES_NO)}
        {standardAnswerInput("requiresSponsorship", "Now or in the future require visa sponsorship?", YES_NO)}
        {standardAnswerInput("over18", "At least 18 years old?", YES_NO)}
        {standardAnswerInput("willingToRelocate", "Willing to relocate?", YES_NO)}
        {standardAnswerInput("workArrangement", "Preferred work arrangement", ["Remote", "Hybrid", "On-site"])}
        {standardAnswerInput("securityClearance", "Currently hold a security clearance?", YES_NO)}
        {standardAnswerInput("nonCompete", "Bound by a non-compete or non-solicitation agreement?", YES_NO)}
        <div className={styles.cardRow}>
          {standardAnswerInput("startDate", "Earliest start / notice period")}
          {standardAnswerInput("salaryExpectation", "Salary expectation (optional)")}
        </div>
      </div>

      {/* EEO answers: stored in their own table and never included in an AI prompt */}
      {eeo && (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Voluntary Self-Identification (EEO)</h2>
          <p className={styles.hint}>
            Optional. Employers ask these for equal employment opportunity reporting. Your answers are stored
            separately from the rest of your profile and are never sent to an AI model; forms are filled from
            them by exact matching only. &quot;Not answered&quot; leaves the field blank for you to review.
          </p>
          {EEO_QUESTION_KEYS.map((key) => eeoSelect(eeo, key))}
        </div>
      )}

      {/* Work Experience */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Work Experience</h2>
        {workExperiences.map((exp, i) => (
          <div key={i} className={styles.card}>
            <div className={styles.formGroup}>
              <label className={styles.label}>Company</label>
              <input
                className={styles.input}
                value={exp.company ?? ""}
                onChange={(e) => {
                  const updated = [...workExperiences];
                  updated[i] = { ...exp, company: e.target.value };
                  setWorkExperiences(updated);
                }}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Title</label>
              <input
                className={styles.input}
                value={exp.title ?? ""}
                onChange={(e) => {
                  const updated = [...workExperiences];
                  updated[i] = { ...exp, title: e.target.value };
                  setWorkExperiences(updated);
                }}
              />
            </div>
            <div className={styles.cardRow}>
              <div className={styles.formGroup}>
                <label className={styles.label}>Start Date</label>
                <input
                  className={styles.input}
                  value={exp.startDate ?? ""}
                  onChange={(e) => {
                    const updated = [...workExperiences];
                    updated[i] = { ...exp, startDate: e.target.value };
                    setWorkExperiences(updated);
                  }}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>End Date</label>
                <input
                  className={styles.input}
                  value={exp.endDate ?? ""}
                  onChange={(e) => {
                    const updated = [...workExperiences];
                    updated[i] = { ...exp, endDate: e.target.value };
                    setWorkExperiences(updated);
                  }}
                />
              </div>
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>
                Bullet Points (one per line)
              </label>
              <textarea
                className={styles.textarea}
                value={(exp.bulletPoints ?? []).join("\n")}
                onChange={(e) => {
                  const updated = [...workExperiences];
                  updated[i] = {
                    ...exp,
                    bulletPoints: e.target.value.split("\n"),
                  };
                  setWorkExperiences(updated);
                }}
              />
            </div>
            <button
              className={styles.removeButton}
              onClick={() =>
                setWorkExperiences(
                  workExperiences.filter((_, idx) => idx !== i),
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          className={styles.addButton}
          onClick={() =>
            setWorkExperiences([
              ...workExperiences,
              {
                company: "",
                title: "",
                startDate: "",
                endDate: "",
                bulletPoints: [],
              },
            ])
          }
        >
          + Add Work Experience
        </button>
      </div>

      {/* Education */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Education</h2>
        {educationList.map((edu, i) => (
          <div key={i} className={styles.card}>
            <div className={styles.formGroup}>
              <label className={styles.label}>School</label>
              <input
                className={styles.input}
                value={edu.school ?? ""}
                onChange={(e) => {
                  const updated = [...educationList];
                  updated[i] = { ...edu, school: e.target.value };
                  setEducationList(updated);
                }}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Degree Level</label>
              <input
                className={styles.input}
                value={edu.degreeLevel ?? ""}
                placeholder="e.g. Bachelor's"
                onChange={(e) => {
                  const updated = [...educationList];
                  updated[i] = { ...edu, degreeLevel: e.target.value };
                  setEducationList(updated);
                }}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Majors (comma-separated)</label>
              <input
                className={styles.input}
                value={(edu.majors ?? []).join(", ")}
                onChange={(e) => {
                  const updated = [...educationList];
                  updated[i] = {
                    ...edu,
                    majors: e.target.value.split(",").map((m) => m.trim()),
                  };
                  setEducationList(updated);
                }}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Minor</label>
              <input
                className={styles.input}
                value={edu.minor ?? ""}
                onChange={(e) => {
                  const updated = [...educationList];
                  updated[i] = { ...edu, minor: e.target.value };
                  setEducationList(updated);
                }}
              />
            </div>
            <div className={styles.cardRow}>
              <div className={styles.formGroup}>
                <label className={styles.label}>Start Date</label>
                <input
                  className={styles.input}
                  value={edu.startDate ?? ""}
                  onChange={(e) => {
                    const updated = [...educationList];
                    updated[i] = { ...edu, startDate: e.target.value };
                    setEducationList(updated);
                  }}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>End Date</label>
                <input
                  className={styles.input}
                  value={edu.endDate ?? ""}
                  onChange={(e) => {
                    const updated = [...educationList];
                    updated[i] = { ...edu, endDate: e.target.value };
                    setEducationList(updated);
                  }}
                />
              </div>
            </div>
            <button
              className={styles.removeButton}
              onClick={() =>
                setEducationList(educationList.filter((_, idx) => idx !== i))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          className={styles.addButton}
          onClick={() =>
            setEducationList([
              ...educationList,
              {
                school: "",
                degreeLevel: "",
                majors: [],
                minor: "",
                startDate: "",
                endDate: "",
              },
            ])
          }
        >
          + Add Education
        </button>
      </div>

      {/* Certifications & Awards */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Certifications & Awards</h2>
        {certs.map((cert, i) => (
          <div key={i} className={styles.card}>
            <div className={styles.formGroup}>
              <label className={styles.label}>Title</label>
              <input
                className={styles.input}
                value={cert.title ?? ""}
                onChange={(e) => {
                  const updated = [...certs];
                  updated[i] = { ...cert, title: e.target.value };
                  setCerts(updated);
                }}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Issuer</label>
              <input
                className={styles.input}
                value={cert.issuer ?? ""}
                onChange={(e) => {
                  const updated = [...certs];
                  updated[i] = { ...cert, issuer: e.target.value };
                  setCerts(updated);
                }}
              />
            </div>
            <div className={styles.cardRow}>
              <div className={styles.formGroup}>
                <label className={styles.label}>Date</label>
                <input
                  className={styles.input}
                  value={cert.date ?? ""}
                  onChange={(e) => {
                    const updated = [...certs];
                    updated[i] = { ...cert, date: e.target.value };
                    setCerts(updated);
                  }}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>Type</label>
                <input
                  className={styles.input}
                  value={cert.type ?? ""}
                  placeholder="certification or award"
                  onChange={(e) => {
                    const updated = [...certs];
                    updated[i] = { ...cert, type: e.target.value };
                    setCerts(updated);
                  }}
                />
              </div>
            </div>
            <button
              className={styles.removeButton}
              onClick={() => setCerts(certs.filter((_, idx) => idx !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          className={styles.addButton}
          onClick={() =>
            setCerts([...certs, { title: "", issuer: "", date: "", type: "" }])
          }
        >
          + Add Certification/Award
        </button>
      </div>

      {/* Supplemental Questions and Information */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}> Supplemental QA </h2>
        {supplementalQa.map((supplementalQaRow, i) => (
          <div key={i} className={styles.card}>
            <div className={styles.formGroup}>
              <label className={styles.label}> Question</label>
              <input
                className={styles.input}
                value={supplementalQaRow.question ?? ""}
                onChange={(e) => {
                  const updated = [...supplementalQa];
                  updated[i] = {
                    ...supplementalQaRow,
                    question: e.target.value,
                  };
                  setSupplementalQA(updated);
                }}
              />
            </div>

            <div className={styles.cardRow}>
              <div className={styles.formGroup}>
                <label className={styles.label}> Answer </label>
                <textarea
                  className={styles.input}
                  value={supplementalQaRow.answer ?? ""}
                  onChange={(e) => {
                    const updated = [...supplementalQa];
                    updated[i] = {
                      ...supplementalQaRow,
                      answer: e.target.value,
                    };
                    setSupplementalQA(updated);
                  }}
                />
              </div>
            </div>
            <button
              className={styles.removeButton}
              onClick={() =>
                setSupplementalQA(supplementalQa.filter((_, idx) => idx !== i))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          className={styles.addButton}
          onClick={() =>
            setSupplementalQA([...supplementalQa, { question: "", answer: "" }])
          }
        >
          + Add Supplemental Info
        </button>
      </div>

      <div className={styles.section}>
        <button className={styles.saveButton} onClick={handleSave}>
          Save Changes
        </button>
        {status && <p className={styles.status}>{status}</p>}
      </div>
    </div>
  );
}
