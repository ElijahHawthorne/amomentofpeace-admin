import type { Announcement, SiteContent, Service } from '../../shared/schema';
import { ItemControls, TextField, moveItem, removeItem, replaceItem } from './fields';

type Errors = Record<string, string>;

// ---------- Services ----------

const newService = (): Service => ({ name: '', description: '', prices: [{ length: '60 min', price: '' }] });

export function ServicesEditor({
  services,
  onChange,
  errors,
}: {
  services: SiteContent['services'];
  onChange: (services: SiteContent['services']) => void;
  errors: Errors;
}) {
  const update = (index: number, patch: Partial<Service>) => onChange(replaceItem(services, index, { ...services[index], ...patch }));

  const remove = (index: number) => {
    const name = services[index].name || 'this service';
    if (window.confirm(`Remove "${name}" from the website?`)) onChange(removeItem(services, index));
  };

  return (
    <div className="stack">
      {errors['services'] && <p className="error">{errors['services']}</p>}

      {services.map((service, i) => {
        const label = service.name || `service ${i + 1}`;
        return (
          <article key={i} className="item">
            <div className="item-header">
              <h3>{service.name || <span className="muted">New service</span>}</h3>
              <ItemControls index={i} count={services.length} itemLabel={label} onMove={(a, b) => onChange(moveItem(services, a, b))} onRemove={remove} />
            </div>

            <TextField label="Service name" value={service.name} onChange={(name) => update(i, { name })} error={errors[`services.${i}.name`]} />
            <TextField
              label="Description"
              multiline
              value={service.description}
              onChange={(description) => update(i, { description })}
              error={errors[`services.${i}.description`]}
            />

            <fieldset className="prices">
              <legend>Prices</legend>
              {errors[`services.${i}.prices`] && <p className="error">{errors[`services.${i}.prices`]}</p>}
              {service.prices.map((p, j) => (
                <div key={j} className="price-row">
                  <TextField
                    label="Length"
                    placeholder="60 min"
                    value={p.length}
                    onChange={(length) => update(i, { prices: replaceItem(service.prices, j, { ...p, length }) })}
                    error={errors[`services.${i}.prices.${j}.length`]}
                  />
                  <TextField
                    label="Price"
                    placeholder="$80"
                    value={p.price}
                    onChange={(price) => update(i, { prices: replaceItem(service.prices, j, { ...p, price }) })}
                    error={errors[`services.${i}.prices.${j}.price`]}
                  />
                  <button
                    type="button"
                    className="icon-button danger price-remove"
                    onClick={() => update(i, { prices: removeItem(service.prices, j) })}
                    disabled={service.prices.length <= 1}
                    aria-label={`Remove ${p.length || 'price'} from ${label}`}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button type="button" className="text-button" onClick={() => update(i, { prices: [...service.prices, { length: '', price: '' }] })}>
                + Add price
              </button>
            </fieldset>
          </article>
        );
      })}

      <button type="button" className="add-button" onClick={() => onChange([...services, newService()])}>
        + Add a service
      </button>
    </div>
  );
}

// ---------- Hours ----------

export function HoursEditor({
  hours,
  onChange,
  errors,
}: {
  hours: SiteContent['hours'];
  onChange: (hours: SiteContent['hours']) => void;
  errors: Errors;
}) {
  return (
    <div className="stack">
      {errors['hours'] && <p className="error">{errors['hours']}</p>}
      {hours.map((row, i) => (
        <div key={i} className="hours-row">
          <TextField
            label="Days"
            placeholder="Monday to Friday"
            value={row.days}
            onChange={(days) => onChange(replaceItem(hours, i, { ...row, days }))}
            error={errors[`hours.${i}.days`]}
          />
          <TextField
            label="Time"
            placeholder="9am – 6pm"
            value={row.time}
            onChange={(time) => onChange(replaceItem(hours, i, { ...row, time }))}
            error={errors[`hours.${i}.time`]}
          />
          <ItemControls
            index={i}
            count={hours.length}
            itemLabel={row.days || `row ${i + 1}`}
            onMove={(a, b) => onChange(moveItem(hours, a, b))}
            onRemove={(idx) => onChange(removeItem(hours, idx))}
          />
        </div>
      ))}
      <button type="button" className="text-button" onClick={() => onChange([...hours, { days: '', time: '' }])}>
        + Add a row
      </button>
    </div>
  );
}

// ---------- Announcements ----------

export function AnnouncementsEditor({
  announcements,
  onChange,
  errors,
}: {
  announcements: Announcement[];
  onChange: (announcements: Announcement[]) => void;
  errors: Errors;
}) {
  const update = (index: number, patch: Partial<Announcement>) =>
    onChange(replaceItem(announcements, index, { ...announcements[index], ...patch }));

  return (
    <div className="stack">
      {errors['announcements'] && <p className="error">{errors['announcements']}</p>}

      {announcements.length === 0 && (
        <p className="empty-state">No announcements right now, so the announcement banner is hidden on the website.</p>
      )}

      {announcements.map((a, i) => {
        const label = a.title || `announcement ${i + 1}`;
        return (
          <article key={i} className="item">
            <div className="item-header">
              <h3>{a.title || <span className="muted">New announcement</span>}</h3>
              <ItemControls
                index={i}
                count={announcements.length}
                itemLabel={label}
                minItems={0}
                onMove={(from, to) => onChange(moveItem(announcements, from, to))}
                onRemove={(idx) => onChange(removeItem(announcements, idx))}
              />
            </div>
            <TextField
              label="Title"
              placeholder="Closed for the holidays"
              value={a.title}
              onChange={(title) => update(i, { title })}
              error={errors[`announcements.${i}.title`]}
            />
            <TextField
              label="Message"
              multiline
              placeholder="We'll be closed December 24–26."
              value={a.message}
              onChange={(message) => update(i, { message })}
              error={errors[`announcements.${i}.message`]}
            />
          </article>
        );
      })}

      {announcements.length < 5 && (
        <button type="button" className="add-button" onClick={() => onChange([...announcements, { title: '', message: '' }])}>
          + Add an announcement
        </button>
      )}
    </div>
  );
}

// ---------- Paragraph lists (About, services statement) ----------

export function ParagraphsEditor({
  field,
  paragraphs,
  onChange,
  errors,
  minItems = 1,
  maxItems,
  emptyMessage,
}: {
  /** Key in SiteContent, used to look up this list's validation errors. */
  field: 'about' | 'servicesStatement';
  paragraphs: string[];
  onChange: (paragraphs: string[]) => void;
  errors: Errors;
  minItems?: number;
  maxItems?: number;
  /** Shown when the list is empty (only reachable when minItems is 0). */
  emptyMessage?: string;
}) {
  return (
    <div className="stack">
      {errors[field] && <p className="error">{errors[field]}</p>}
      {paragraphs.length === 0 && emptyMessage && <p className="empty-state">{emptyMessage}</p>}
      {paragraphs.map((text, i) => (
        <div key={i} className="paragraph-row">
          <TextField
            label={`Paragraph ${i + 1}`}
            multiline
            value={text}
            onChange={(v) => onChange(replaceItem(paragraphs, i, v))}
            error={errors[`${field}.${i}`]}
          />
          <ItemControls
            index={i}
            count={paragraphs.length}
            itemLabel={`paragraph ${i + 1}`}
            minItems={minItems}
            onMove={(a, b) => onChange(moveItem(paragraphs, a, b))}
            onRemove={(idx) => onChange(removeItem(paragraphs, idx))}
          />
        </div>
      ))}
      {(maxItems === undefined || paragraphs.length < maxItems) && (
        <button type="button" className="text-button" onClick={() => onChange([...paragraphs, ''])}>
          + Add a paragraph
        </button>
      )}
    </div>
  );
}
