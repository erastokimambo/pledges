// Platform super admins (the product owner). Keep in step with superAdmin() in firestore.rules,
// which is what actually enforces access. The account's email must be verified.
export const SUPER_ADMIN_EMAILS = ['kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com'];

export const isSuperAdminEmail = (email: string) => SUPER_ADMIN_EMAILS.includes(email.toLowerCase());
