"use client";

import { useActionState, useState } from "react";
import { removeSponsorAction, saveSponsorAction, type SponsorFormState } from "../../actions";

type Sponsor = { id: string; name: string; logoUrl: string; url: string | null; sortOrder: number; hidden: boolean };

/** Edits a sponsor, or adds one when `sponsor` is omitted. */
export function SponsorEditor({ sponsor }: { sponsor?: Sponsor }) {
  const [state, action, pending] = useActionState<SponsorFormState, FormData>(saveSponsorAction, {});
  // Re-keyed after each save so the fields and the logo preview start fresh.
  return <Fields key={state.saved ?? 0} sponsor={sponsor} state={state} action={action} pending={pending} />;
}

function Fields({
  sponsor,
  state,
  action,
  pending,
}: {
  sponsor?: Sponsor;
  state: SponsorFormState;
  action: (form: FormData) => void;
  pending: boolean;
}) {
  const v = state.values;
  // Preview of a newly chosen file before it's uploaded.
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <form action={action} className="admin-form">
      {sponsor && <input type="hidden" name="id" value={sponsor.id} />}
      <label className="admin-field">
        <span>Name</span>
        <input name="name" defaultValue={v?.name ?? sponsor?.name} placeholder="e.g. Chivita" maxLength={80} required />
      </label>
      <label className="admin-field">
        <span>Website (optional)</span>
        <input name="url" defaultValue={v?.url ?? sponsor?.url ?? ""} placeholder="https://…" inputMode="url" />
      </label>
      <label className="admin-field admin-wide">
        <span>{sponsor ? "Replace logo (optional)" : "Logo"}: PNG, JPG, WebP or SVG, up to 2MB. Transparent PNG or SVG looks best.</span>
        <div className="ad-logo-pick">
          <span className="ad-sponsor-logo ad-sponsor-logo-lg">
            {preview || sponsor ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview ?? sponsor!.logoUrl} alt="" />
            ) : (
              <small>No logo yet</small>
            )}
          </span>
          <input
            type="file"
            name="logo"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            required={!sponsor}
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPreview(f ? URL.createObjectURL(f) : null);
            }}
          />
        </div>
      </label>
      <label className="admin-field">
        <span>Order</span>
        <input name="sortOrder" inputMode="numeric" defaultValue={v?.sortOrder ?? sponsor?.sortOrder ?? 0} />
      </label>
      <label className="admin-check">
        <input type="checkbox" name="hidden" defaultChecked={v ? v.hidden === "on" : sponsor?.hidden} />
        <span>Hide from the site</span>
      </label>

      {state.error && (
        <p className="admin-error admin-wide" role="alert">
          {state.error}
        </p>
      )}
      <div className="admin-actions admin-wide">
        <button className="admin-btn" disabled={pending}>
          {pending ? "Saving…" : sponsor ? "Save changes" : "Add sponsor"}
        </button>
        {state.saved && !pending && <span className="admin-ok">Saved</span>}
        {sponsor && (
          <button
            className="admin-btn admin-btn-danger"
            formAction={removeSponsorAction}
            formNoValidate
            onClick={(e) => {
              if (!confirm(`Remove ${sponsor.name} from the sponsors? Their logo is deleted too.`)) e.preventDefault();
            }}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
