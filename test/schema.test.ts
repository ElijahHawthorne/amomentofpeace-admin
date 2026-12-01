import { describe, expect, it } from 'vitest';
import { SiteContentSchema, fieldErrors } from '../shared/schema';
import { sampleContent } from './helpers';

// The same schema runs in the browser (inline errors) and in the Worker (gatekeeper before commit).

const errorsFor = (content: unknown) => {
  const result = SiteContentSchema.safeParse(content);
  return result.success ? {} : fieldErrors(result.error);
};

describe('SiteContentSchema', () => {
  it('accepts the current site content', () => {
    expect(SiteContentSchema.safeParse(sampleContent()).success).toBe(true);
  });

  it.each([
    ['phone', '555', 'Phone number looks incomplete'],
    ['email', 'not-an-email', 'Email looks invalid'],
    ['bookingUrl', 'amomentofpeace.noterro.com', 'Booking link must be a full link starting with https://'],
    ['bookingUrl', 'javascript:alert(1)', 'Booking link must be a full link starting with https://'],
  ])('rejects %s = %j', (field, value, message) => {
    expect(errorsFor({ ...sampleContent(), [field]: value })[field]).toBe(message);
  });

  it.each(['32771', '32771-1234'])('accepts ZIP %s', (zip) => {
    const content = sampleContent();
    content.address.zip = zip;
    expect(errorsFor(content)['address.zip']).toBeUndefined();
  });

  it('treats whitespace-only text as empty', () => {
    expect(errorsFor({ ...sampleContent(), tagline: '   ' }).tagline).toBe('Tagline is required');
  });

  it('requires at least one service, and at least one price per service', () => {
    expect(errorsFor({ ...sampleContent(), services: [] }).services).toBe('Add at least one service');

    const content = sampleContent();
    content.services[0].prices = [];
    expect(errorsFor(content)['services.0.prices']).toBe('Add at least one price');
  });

  it('allows zero announcements and caps them at five', () => {
    const one = { title: 'Notice', message: 'Details' };
    expect(errorsFor({ ...sampleContent(), announcements: [] })).toEqual({});
    expect(errorsFor({ ...sampleContent(), announcements: Array(5).fill(one) })).toEqual({});
    expect(errorsFor({ ...sampleContent(), announcements: Array(6).fill(one) }).announcements).toBe('Keep it to 5 announcements or fewer');
  });

  it('allows an empty services statement, caps it at three paragraphs, and rejects blank ones', () => {
    expect(errorsFor({ ...sampleContent(), servicesStatement: [] })).toEqual({});
    expect(errorsFor({ ...sampleContent(), servicesStatement: ['One.', 'Two.', 'Three.'] })).toEqual({});
    expect(errorsFor({ ...sampleContent(), servicesStatement: ['1', '2', '3', '4'] }).servicesStatement).toBe(
      'Keep the statement to 3 paragraphs or fewer',
    );
    expect(errorsFor({ ...sampleContent(), servicesStatement: ['Fine.', '   '] })['servicesStatement.1']).toBe('Paragraph is required');
  });

  it('rejects unknown keys at every level', () => {
    const content = sampleContent();
    (content.services[0] as Record<string, unknown>).extra = true;
    expect(SiteContentSchema.safeParse(content).success).toBe(false);
  });
});
