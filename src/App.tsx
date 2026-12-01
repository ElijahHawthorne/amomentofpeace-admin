import { useCallback, useEffect, useMemo, useState } from 'react';
import { SiteContentSchema, fieldErrors, type SiteContent } from '../shared/schema';
import { ApiRequestError, loadContent, saveContent } from './api';
import { Section, TextField } from './components/fields';
import { AnnouncementsEditor, HoursEditor, ParagraphsEditor, ServicesEditor } from './components/editors';

const SITE_URL = 'https://amomentofpeacespa.com';

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' };

type PublishState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'published'; commitUrl: string }
  | { status: 'error'; message: string }
  | { status: 'conflict'; message: string };

export default function App() {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [user, setUser] = useState('');
  const [sha, setSha] = useState('');
  const [published, setPublished] = useState<SiteContent | null>(null); // last version on GitHub
  const [draft, setDraft] = useState<SiteContent | null>(null); // what's in the form
  const [publish, setPublish] = useState<PublishState>({ status: 'idle' });
  const [showErrors, setShowErrors] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const fetchContent = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const data = await loadContent();
      setUser(data.user);
      setSha(data.sha);
      setPublished(data.content);
      setDraft(data.content);
      setPublish({ status: 'idle' });
      setShowErrors(false);
      setServerErrors({});
      setLoad({ status: 'ready' });
    } catch (err) {
      setLoad({ status: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
    }
  }, []);

  useEffect(() => {
    void fetchContent();
  }, [fetchContent]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(published), [draft, published]);

  const errors = useMemo(() => {
    if (!draft) return {};
    const result = SiteContentSchema.safeParse(draft);
    return { ...serverErrors, ...(result.success ? {} : fieldErrors(result.error)) };
  }, [draft, serverErrors]);
  const errorCount = Object.keys(errors).length;
  const visibleErrors = showErrors ? errors : {};

  // Warn before closing the tab with unpublished changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (patch: Partial<SiteContent>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setServerErrors({});
    if (publish.status === 'published' || publish.status === 'error') setPublish({ status: 'idle' });
  };

  const onPublish = async () => {
    if (!draft) return;
    setShowErrors(true);
    if (errorCount > 0) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setPublish({ status: 'saving' });
    try {
      const result = await saveContent(draft, sha);
      setSha(result.sha);
      setPublished(draft);
      setShowErrors(false);
      setPublish({ status: 'published', commitUrl: result.commitUrl });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.body.code === 'conflict') return setPublish({ status: 'conflict', message: err.message });
        if (err.body.fields) setServerErrors(err.body.fields);
      }
      setPublish({ status: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
    }
  };

  const onDiscard = () => {
    if (window.confirm('Throw away your unpublished changes?')) {
      setDraft(published);
      setShowErrors(false);
      setServerErrors({});
      setPublish({ status: 'idle' });
    }
  };

  if (load.status === 'loading') return <p className="center muted">Loading your site…</p>;
  if (load.status === 'error' || !draft)
    return (
      <div className="center">
        <p className="error">{load.status === 'error' ? load.message : 'Something went wrong.'}</p>
        <button type="button" className="primary" onClick={() => void fetchContent()}>
          Try again
        </button>
      </div>
    );

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <h1>Site editor</h1>
            <p className="muted small">
              Signed in as {user} ·{' '}
              <a href={SITE_URL} target="_blank" rel="noreferrer">
                View live site ↗
              </a>
            </p>
          </div>
          <div className="actions">
            <StatusText dirty={dirty} publish={publish} />
            {dirty && publish.status !== 'saving' && (
              <button type="button" className="secondary" onClick={onDiscard}>
                Discard
              </button>
            )}
            <button type="button" className="primary" onClick={() => void onPublish()} disabled={!dirty || publish.status === 'saving'}>
              {publish.status === 'saving' ? 'Publishing…' : 'Publish changes'}
            </button>
          </div>
        </div>
      </header>

      <main className="content">
        {publish.status === 'published' && (
          <div className="banner success" role="status">
            <strong>Published!</strong> Your website will show the changes in about 2 minutes.{' '}
            <a href={publish.commitUrl} target="_blank" rel="noreferrer">
              View change history ↗
            </a>
          </div>
        )}
        {publish.status === 'error' && (
          <div className="banner danger" role="alert">
            {publish.message}
          </div>
        )}
        {publish.status === 'conflict' && (
          <div className="banner danger" role="alert">
            {publish.message}{' '}
            <button type="button" className="text-button" onClick={() => void fetchContent()}>
              Reload latest version
            </button>
          </div>
        )}
        {showErrors && errorCount > 0 && (
          <div className="banner danger" role="alert">
            {errorCount === 1 ? '1 field needs' : `${errorCount} fields need`} fixing before you can publish. They're marked in red below.
          </div>
        )}

        <Section
          id="announcements"
          title="Announcements"
          description="Shown in a banner at the top of the website, e.g. holiday closures or specials. Remove them all to hide the banner."
        >
          <AnnouncementsEditor announcements={draft.announcements} onChange={(announcements) => edit({ announcements })} errors={visibleErrors} />
        </Section>

        <Section id="business" title="Business">
          <TextField label="Business name" value={draft.name} onChange={(name) => edit({ name })} error={visibleErrors.name} />
          <TextField label="Tagline" hint="The big headline at the top of the home page." value={draft.tagline} onChange={(tagline) => edit({ tagline })} error={visibleErrors.tagline} />
          <TextField label="Service area" value={draft.serviceArea} onChange={(serviceArea) => edit({ serviceArea })} error={visibleErrors.serviceArea} />
          <div className="two-col">
            <TextField label="Therapist name" value={draft.therapist} onChange={(therapist) => edit({ therapist })} error={visibleErrors.therapist} />
            <TextField
              label="License number"
              value={draft.licenseNumber}
              onChange={(licenseNumber) => edit({ licenseNumber })}
              error={visibleErrors.licenseNumber}
            />
          </div>
        </Section>

        <Section id="contact" title="Contact & booking">
          <div className="two-col">
            <TextField label="Phone" type="tel" value={draft.phone} onChange={(phone) => edit({ phone })} error={visibleErrors.phone} />
            <TextField label="Email" type="email" value={draft.email} onChange={(email) => edit({ email })} error={visibleErrors.email} />
          </div>
          <TextField
            label="Booking link"
            type="url"
            hint="Where the “Book now” buttons go."
            value={draft.bookingUrl}
            onChange={(bookingUrl) => edit({ bookingUrl })}
            error={visibleErrors.bookingUrl}
          />
        </Section>

        <Section id="address" title="Address">
          <TextField
            label="Street"
            value={draft.address.street}
            onChange={(street) => edit({ address: { ...draft.address, street } })}
            error={visibleErrors['address.street']}
          />
          <div className="three-col">
            <TextField label="City" value={draft.address.city} onChange={(city) => edit({ address: { ...draft.address, city } })} error={visibleErrors['address.city']} />
            <TextField label="State" value={draft.address.state} onChange={(state) => edit({ address: { ...draft.address, state } })} error={visibleErrors['address.state']} />
            <TextField label="ZIP" value={draft.address.zip} onChange={(zip) => edit({ address: { ...draft.address, zip } })} error={visibleErrors['address.zip']} />
          </div>
        </Section>

        <Section id="services" title="Services & prices" description="Shown in this order on the website. Use the arrows to reorder.">
          <ServicesEditor services={draft.services} onChange={(services) => edit({ services })} errors={visibleErrors} />
        </Section>

        <Section
          id="services-statement"
          title="Services statement"
          description="One statement for the whole services section, shown centered below all the service cards."
        >
          <ParagraphsEditor
            field="servicesStatement"
            paragraphs={draft.servicesStatement}
            onChange={(servicesStatement) => edit({ servicesStatement })}
            errors={visibleErrors}
            minItems={0}
            maxItems={3}
            emptyMessage="No statement right now, so nothing shows below the services on the website."
          />
        </Section>

        <Section id="hours" title="Hours">
          <HoursEditor hours={draft.hours} onChange={(hours) => edit({ hours })} errors={visibleErrors} />
        </Section>

        <Section id="about" title="About" description="Each paragraph shows as its own block of text.">
          <ParagraphsEditor field="about" paragraphs={draft.about} onChange={(about) => edit({ about })} errors={visibleErrors} />
        </Section>

        <Section id="policies" title="Policies">
          <TextField label="Policies" multiline value={draft.policies} onChange={(policies) => edit({ policies })} error={visibleErrors.policies} />
        </Section>
      </main>
    </>
  );
}

function StatusText({ dirty, publish }: { dirty: boolean; publish: PublishState }) {
  const text = publish.status === 'saving' ? 'Publishing…' : dirty ? 'Unpublished changes' : publish.status === 'published' ? 'Published ✓' : 'Up to date';
  return (
    <span className={`status ${dirty ? 'status-dirty' : ''}`} aria-live="polite">
      {text}
    </span>
  );
}
