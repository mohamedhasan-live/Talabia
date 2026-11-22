# Independent development of the KAYO HRMS (intellectual property note)

Owner's instruction (2026-11-22): build a complete HR system inside KAYO, using a known open-source HR product only as a
functional reference, without copying anything protected from it.

## Method followed

1. **No source code read or copied.** The reference product's repository was not opened, cloned, downloaded or
   inspected. No file, function, class, template, style sheet, schema, migration, fixture, translation file, icon,
   image or text from it is in this project.
2. **Only general, public HR concepts were used**: employee records, departments, positions, shifts, attendance,
   leave, payroll, advances, approvals, end of service. These are common to every HR system and to labour practice;
   they are not anyone's property.
3. **Our own design.** The database (`private.hr_*` tables, `public.platform_hr_*` functions), the business rules,
   the permission keys (`hr.view`, `hr.att.approve`, …), the screen layout, the names and the Arabic and English
   wording were designed for KAYO, following its existing architecture (Supabase functions with actor, permission,
   scope and audit; the platform page and its look).
4. **No brand of the reference product** is used anywhere in the product, its screens or its documentation shown to
   users.
5. **No new third-party package** was added for the HRMS (see `THIRD_PARTY_LICENSES.md`).
6. **Labour-law figures** (leave days, overtime rate, end-of-service, social insurance) are stored as dated rules
   with their source, not built into code, and are to be checked against the official Saudi texts before use.

## Points for a legal review (human)

- The reference product is licensed under the GNU GPL v3. Because no code or other material of it was used, its
  license does not reach KAYO. A lawyer may confirm this before KAYO is sold.
- Saudi labour, social-insurance and wage-protection rules: the system lets them be entered as data with a source
  and a start date; their correctness needs a qualified review before payroll is relied on.
- Personal data (IDs, passports, salaries): Saudi Personal Data Protection Law obligations (purpose, retention,
  access) are a policy matter for the owner; the system gives permissions, masking and an audit log as tools.

## Update 2026-11-22 (1.7.424 to 1.7.428)
- Payroll, advances, assets, cases, offboarding, recruitment, performance, training, portal, alerts, reports, audit and suggestions were written from the owner's requirements and general HR practice only. No code, schema, screen, text, template or icon of any reference product was read, copied or adapted. No new dependency was added.
- Country rules (overtime, absence, end of service, social insurance) are stored as data with a source note and an unverified flag; they are not legal advice and need a review against the official texts.

## Update 1.7.437
- The face print feature uses an open-source library under MIT (with TensorFlow.js, Apache-2.0), both allowing commercial use; listed in THIRD_PARTY_LICENSES.md with the licence file shipped beside it. The owner's reference screenshots of another product were used only to list missing features; no screen, text, icon or layout was copied, and that product is not named in the app.
- Face prints are personal biometric data: written consent is recorded (text and date) before enrolment, only the encrypted 128-number descriptor is stored (pgcrypto with a key in Supabase Vault), no image is kept or sent, matching runs on the device, and the print can be deleted by the employee, by HR, and is deleted when service ends. Ordinary punching stays available. A legal review of consent wording against the Personal Data Protection Law is advised.
