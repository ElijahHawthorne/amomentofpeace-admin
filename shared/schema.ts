import { z } from 'zod';

// The shape of content/site.json in the site repo.
// Used by the admin form (to show errors as she types) and by the Worker
// (to refuse to commit anything that would break the site build).

const required = (label: string) => z.string().trim().min(1, `${label} is required`);

const httpsUrl = (label: string) =>
  required(label).refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, `${label} must be a full link starting with https://`);

export const PriceSchema = z.strictObject({
  length: required('Length'),
  price: required('Price'),
});

export const ServiceSchema = z.strictObject({
  name: required('Service name'),
  description: required('Description'),
  prices: z.array(PriceSchema).min(1, 'Add at least one price'),
});

export const HoursSchema = z.strictObject({
  days: required('Days'),
  time: required('Time'),
});

export const AnnouncementSchema = z.strictObject({
  title: required('Title'),
  message: required('Message'),
});

export const SiteContentSchema = z.strictObject({
  name: required('Business name'),
  tagline: required('Tagline'),
  therapist: required('Therapist name'),
  licenseNumber: required('License number'),
  phone: required('Phone').regex(/\d{3}.*\d{4}/, 'Phone number looks incomplete'),
  email: required('Email').regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email looks invalid'),
  bookingUrl: httpsUrl('Booking link'),
  address: z.strictObject({
    street: required('Street'),
    city: required('City'),
    state: required('State'),
    zip: required('ZIP').regex(/^\d{5}(-\d{4})?$/, 'ZIP must be 5 digits'),
  }),
  serviceArea: required('Service area'),
  hours: z.array(HoursSchema).min(1, 'Add at least one row of hours'),
  services: z.array(ServiceSchema).min(1, 'Add at least one service'),
  about: z.array(required('Paragraph')).min(1, 'Add at least one paragraph'),
  policies: required('Policies'),
  // Optional in the file (defaults to an empty list) so this editor can load content
  // saved before announcements existed. An empty list hides the section on the site.
  announcements: z.array(AnnouncementSchema).max(5, 'Keep it to 5 announcements or fewer').default([]),
  // One statement for the whole services section, shown below the cards. Empty hides it.
  // Defaults to [] so files saved before this field existed still load.
  servicesStatement: z.array(required('Paragraph')).max(3, 'Keep the statement to 3 paragraphs or fewer').default([]),
});

export type SiteContent = z.infer<typeof SiteContentSchema>;
export type Announcement = z.infer<typeof AnnouncementSchema>;
export type Service = z.infer<typeof ServiceSchema>;

/** Field path → first error message, e.g. { "services.0.name": "Service name is required" }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

// --- API contract shared by the Worker and the frontend ---

export interface ContentResponse {
  content: SiteContent;
  /** GitHub blob SHA of the file; sent back on save to detect conflicting edits. */
  sha: string;
  user: string;
}

export interface SaveRequest {
  content: SiteContent;
  sha: string;
}

export interface SaveResponse {
  sha: string;
  commitUrl: string;
}

export interface ApiError {
  error: string;
  code: 'unauthorized' | 'invalid' | 'conflict' | 'github' | 'bad_request' | 'not_found';
  fields?: Record<string, string>;
}
